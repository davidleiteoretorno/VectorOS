FROM python:3.13-slim
WORKDIR /app
COPY serve-local.py calendar_db.py index.html styles.css app.js today.js projects.js offline-queue.js manifest.webmanifest sw.js calendar-icon.png calendar-icon-large.png ./
ENV CALENDAR_BIND=0.0.0.0
ENV CALENDAR_DATA=/data
RUN mkdir /data && chown 65534:65534 /data
USER 65534:65534
CMD ["python", "-B", "serve-local.py"]
