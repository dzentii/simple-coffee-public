FROM mongo:6.0

COPY entrypoint.sh /usr/local/bin/private-mongo-entrypoint.sh
RUN chmod 755 /usr/local/bin/private-mongo-entrypoint.sh
ENTRYPOINT ["/usr/local/bin/private-mongo-entrypoint.sh"]
CMD ["mongod"]
