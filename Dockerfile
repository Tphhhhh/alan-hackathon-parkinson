FROM public.ecr.aws/docker/library/busybox:1.36
COPY tick.txt /www/tick.txt
RUN mkdir -p /www/api && echo ok > /www/api/zones && echo ok > /www/index.html
EXPOSE 8000
CMD ["httpd", "-f", "-p", "8000", "-h", "/www"]
