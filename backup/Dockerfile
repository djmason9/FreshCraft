# mongodump/mongorestore come with the official mongo image; add rclone for Backblaze B2.
FROM mongo:8
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && curl -fsSL https://downloads.rclone.org/rclone-current-linux-$(dpkg --print-architecture).zip -o /tmp/rclone.zip \
 && unzip -j /tmp/rclone.zip '*/rclone' -d /usr/local/bin && chmod +x /usr/local/bin/rclone \
 && rm -rf /tmp/rclone.zip /var/lib/apt/lists/*
COPY backup.sh restore.sh common.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore.sh
ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD ["loop"]
