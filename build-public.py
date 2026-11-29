"""Build public files only. The destination must be new and outside this repository."""
import argparse
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
FILES = ('index.html', 'styles.css', 'appearance.js', 'app.js', 'today.js', 'projects.js', 'offline-queue.js', 'manifest.webmanifest', 'sw.js', 'vectoros-icon.png', 'vectoros-icon-large.png')

FILES += ('geist.woff2', 'geist-mono.woff2', 'geist-OFL.txt', 'workspace.js')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('destination', help='New output directory outside the repository')
    dest = Path(parser.parse_args().destination).resolve()
    if dest == ROOT or ROOT in dest.parents:
        parser.error('The destination must be outside the repository')
    if dest.exists():
        parser.error('The destination already exists; choose a new path')
    dest.mkdir(parents=True)
    for name in FILES:
        shutil.copyfile(ROOT / name, dest / name)
    print('Public artifact created:', dest)
    print('Files:', ', '.join(FILES))

if __name__ == '__main__':
    main()
