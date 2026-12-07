# Empty unless the build is given --build-context qq-deb=DIR holding a
# linuxqq.deb, as scripts/fetch-qq.sh prepares. Otherwise QQ_URL is downloaded.
FROM scratch AS qq-deb

FROM jlesage/baseimage-gui:ubuntu-24.04-v4.14.0

ARG QQ_URL=https://qqdl.gtimg.cn/qqfile/QQNT/9.9.38/beta/c5991759/linuxqq_3.2.36-55123_amd64.deb
ARG QQ_SHA512=19c52c9840fc68f4fac0a5ac6e88e636c1310fb03cd5ef5f2fa5982c1d37d7c0d9f82b29d2419400c99e09cee1b6a6c331353040e19fcd0ba76bd6973d8575bb

LABEL org.opencontainers.image.title="qq-linux-web" \
      org.opencontainers.image.description="Official Linux QQ in the browser, with notification forwarding" \
      org.opencontainers.image.source="https://github.com/Mr-Quin/qq-linux-web" \
      qq.url=$QQ_URL

RUN --mount=type=bind,from=qq-deb,target=/qq-deb \
    add-pkg curl ca-certificates \
    && if [ -f /qq-deb/linuxqq.deb ]; then cp /qq-deb/linuxqq.deb /tmp/linuxqq.deb; \
       else curl -fsSL --retry 5 --retry-all-errors --connect-timeout 30 -o /tmp/linuxqq.deb "$QQ_URL"; fi \
    && echo "$QQ_SHA512  /tmp/linuxqq.deb" | sha512sum -c - \
    && add-pkg /tmp/linuxqq.deb fonts-noto-cjk libgbm1 libasound2t64 libnotify4 python3-dbus python3-gi apprise xdotool x11-utils \
    && rm /tmp/linuxqq.deb \
    && install_app_icon.sh file:///usr/share/icons/hicolor/512x512/apps/qq.png \
    && set-cont-env APP_NAME "QQ" \
    && set-cont-env APP_VERSION "$(dpkg-query -W -f='${Version}' linuxqq)"

COPY --chmod=755 startapp.sh /startapp.sh
COPY src/qq_notify_forward /opt/qq-notify-forward/qq_notify_forward
COPY rootfs/ /

# The settings page sits inside the base image's server block so that its
# login covers the page too.
RUN sed -i 's|^\(\s*\)include /var/tmp/nginx/term\[\.\]conf;|&\n\1include /etc/nginx-qq/notify.conf;|' \
        /opt/base/etc/nginx/default_site.conf \
    && grep -q 'include /etc/nginx-qq/notify.conf;' /opt/base/etc/nginx/default_site.conf

# Without WEB_NOTIFICATION nothing accepts QQ's desktop notifications, and the
# base image only allows it over its own HTTPS.
ENV SECURE_CONNECTION=1 \
    WEB_NOTIFICATION=1 \
    KEEP_APP_RUNNING=1

EXPOSE 5800
