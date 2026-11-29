"""Store and recover local Calendar 2.0 migration snapshots."""
import argparse
from contextlib import closing
from datetime import date, datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import sys
from tempfile import NamedTemporaryFile

DATA = Path(os.environ.get('CALENDAR_DATA', 'data'))
LIMIT = 5 * 1024 * 1024
KEYS = set('weekly_planner_data weekly_planner_history calendar_events '
           'weekly_planner_schedules weekly_planner_week_start weekly_planner_week_order '
           'calendar_november_2026_tasks_imported weekly_planner_october_2026_imported life_today life_projects '
           'study_week_template study_daily_progress'.split())


def load_snapshot(raw):
    if len(raw) > LIMIT:
        raise ValueError('O JSON deve ter até 5 MB.')
    document = json.loads(raw)
    if not isinstance(document, dict) or document.get('format') != 'produtividade' or document.get('version') != 1:
        raise ValueError('Formato de backup inválido.')
    storage = document.get('storage')
    if not isinstance(storage, dict) or any(key not in KEYS or not isinstance(value, str) for key, value in storage.items()):
        raise ValueError('Campos de backup inválidos.')
    shapes = {'calendar_events': list, 'weekly_planner_data': list,
              'weekly_planner_schedules': dict, 'weekly_planner_history': dict, 'life_today': dict, 'life_projects': dict,
              'study_week_template': list, 'study_daily_progress': dict}
    for key, shape in shapes.items():
        if key in storage and not isinstance(json.loads(storage[key]), shape):
            raise ValueError(f'Formato inválido para {key}.')
    return json.dumps(document, ensure_ascii=False)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['import', 'export', 'backup'])
    args = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DATA / 'calendar.sqlite3') as db:
        db.execute('CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE)')
        if args.action == 'import':
            data = load_snapshot(sys.stdin.buffer.read(LIMIT + 1))
            db.execute('INSERT OR IGNORE INTO snapshots(body) VALUES (?)', (data,))
            db.commit()
            create_backup(db)
            print('Cópia importada para o banco local. Os dados do navegador continuam intactos.')
        elif args.action == 'export':
            row = db.execute('SELECT body FROM snapshots ORDER BY id DESC LIMIT 1').fetchone()
            if row is None:
                parser.exit(1, 'O banco ainda não tem uma cópia importada.\n')
            sys.stdout.buffer.write(row[0].encode('utf-8'))
        elif db.execute('SELECT 1 FROM snapshots LIMIT 1').fetchone() or read_live_snapshot() or read_item_changes(0)['changes']:
            create_backup(db)


def live_connection():
    DATA.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(DATA / 'calendar.sqlite3')


def save_live_snapshot(body):
    with closing(live_connection()) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS live_snapshot (id INTEGER PRIMARY KEY, body TEXT NOT NULL)')
        db.execute('INSERT INTO live_snapshot VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET body=excluded.body', (body,))


def read_live_snapshot():
    with closing(live_connection()) as db:
        exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='live_snapshot'").fetchone()
        if exists:
            row = db.execute('SELECT body FROM live_snapshot WHERE id=1').fetchone()
            if row:
                return row[0]
    return None


def open_item_log(db):
    db.execute('''CREATE TABLE IF NOT EXISTS item_changes (
        revision INTEGER PRIMARY KEY,
        operation_id TEXT NOT NULL UNIQUE,
        item_id TEXT NOT NULL,
        base_revision INTEGER NOT NULL,
        body TEXT NOT NULL
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS item_changes_by_item ON item_changes(item_id, revision DESC)')


def item_change(row):
    return {'revision': row[0], 'itemId': row[1], 'item': json.loads(row[2])}


def read_item_changes(after):
    if type(after) is not int or not 0 <= after < 2**63:
        raise ValueError('Cursor inválido.')
    with closing(live_connection()) as db:
        open_item_log(db)
        changes = db.execute('SELECT revision, item_id, body FROM item_changes WHERE revision > ? ORDER BY revision LIMIT 101', (after,)).fetchall()
    page = changes[:100]
    return {'changes': [item_change(row) for row in page], 'cursor': page[-1][0] if page else after, 'hasMore': len(changes) > 100}


def validate_item_operation(operation):
    if not isinstance(operation, dict) or set(operation) != {'operationId', 'itemId', 'baseRevision', 'item'}:
        raise ValueError('Operação inválida.')
    operation_id, item_id, base, item = (operation[key] for key in ('operationId', 'itemId', 'baseRevision', 'item'))
    if any(not isinstance(value, str) or not value.strip() or len(value) > 128 for value in (operation_id, item_id)):
        raise ValueError('Identificador inválido.')
    if type(base) is not int or not 0 <= base < 2**63:
        raise ValueError('Revisão inválida.')
    if item is not None:
        if not isinstance(item, dict) or item.get('id') != item_id or item.get('kind') not in ('task', 'event', 'appointment'):
            raise ValueError('Item inválido.')
        title = item.get('title')
        if not isinstance(title, str) or not title.strip() or len(title) > 120:
            raise ValueError('Título inválido.')
        for key in ('date', 'dueDate'):
            value = item.get(key, '' if key == 'dueDate' else None)
            if not isinstance(value, str) or value and date.fromisoformat(value).isoformat() != value:
                raise ValueError('Data inválida.')
        for key in ('time', 'endTime', 'departureTime', 'category', 'notes', 'area', 'confirmation', 'projectId'):
            if key in item and item[key] is not None and not isinstance(item[key], str):
                raise ValueError('Campo de item inválido.')
        for key in ('done', 'archived'):
            if key in item and not isinstance(item[key], bool):
                raise ValueError('Indicador de item inválido.')
    return operation_id, item_id, base, json.dumps(item, ensure_ascii=False, sort_keys=True, allow_nan=False)


def record_item_change(operation):
    operation_id, item_id, base, body = validate_item_operation(operation)
    with closing(live_connection()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        open_item_log(db)
        existing = db.execute('SELECT revision, item_id, body, base_revision FROM item_changes WHERE operation_id = ?', (operation_id,)).fetchone()
        if existing:
            if existing[1:] != (item_id, body, base):
                return 409, {'error': 'operation_id_reused'}
            return 200, item_change(existing)
        current = db.execute('SELECT revision, item_id, body FROM item_changes WHERE item_id = ? ORDER BY revision DESC LIMIT 1', (item_id,)).fetchone()
        if base != (current[0] if current else 0):
            return 409, {'error': 'revision_conflict', 'current': item_change(current) if current else None}
        revision = db.execute('INSERT INTO item_changes(operation_id, item_id, base_revision, body) VALUES (?, ?, ?, ?)', (operation_id, item_id, base, body)).lastrowid
        return 201, {'revision': revision, 'itemId': item_id, 'item': json.loads(body)}


def create_backup(db):
    backups = DATA / 'backups'
    backups.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).date().isoformat()
    target = backups / f'calendario-{stamp}.sqlite3'
    with NamedTemporaryFile(dir=backups, delete=False) as temporary:
        path = Path(temporary.name)
    try:
        with closing(sqlite3.connect(path)) as copy:
            db.backup(copy)
        os.replace(path, target)
    finally:
        path.unlink(missing_ok=True)


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, sqlite3.Error) as error:
        sys.exit(str(error))
