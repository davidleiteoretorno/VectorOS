FROM python:3.13-slim
WORKDIR /app
COPY serve-local.py vectoros_db.py index.html styles.css appearance.js app.js today.js projects.js offline-queue.js manifest.webmanifest sw.js vectoros-icon.png vectoros-icon-large.png ./
ENV CALENDAR_BIND=0.0.0.0
COPY geist.woff2 geist-mono.woff2 geist-OFL.txt workspace.js ./
ENV CALENDAR_DATA=/data
RUN mkdir /data && chown 65534:65534 /data
USER 65534:65534
CMD ["python", "-B", "serve-local.py"]
