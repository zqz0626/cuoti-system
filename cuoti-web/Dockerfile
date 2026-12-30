# 构建阶段：Maven 打包 Spring Boot 可执行 jar
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY backend-java/pom.xml ./
RUN mvn -B -DskipTests dependency:go-offline
COPY backend-java/src ./src
RUN mvn -B -DskipTests package

# 运行阶段：JRE 21 + Chromium（PDF 渲染）
FROM eclipse-temurin:21-jre-bookworm
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium fonts-noto-cjk ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /build/target/cuoti-web-server-0.1.0-SNAPSHOT.jar /app/app.jar
COPY public /app/public

ENV TZ=Asia/Shanghai \
    CUOTI_WEB_HOST=0.0.0.0 \
    CUOTI_WEB_PORT=8787 \
    CUOTI_HOME=/data/.cuoti-system \
    CUOTI_PUBLIC_DIR=/app/public \
    CUOTI_CHROME=/usr/bin/chromium \
    CUOTI_NO_SANDBOX=1 \
    CUOTI_SECURE_COOKIE=1

RUN mkdir -p /data && useradd --system --create-home --uid 10001 cuoti && chown -R cuoti:cuoti /app /data
USER cuoti
EXPOSE 8787
CMD ["java", "-Duser.timezone=Asia/Shanghai", "-Djava.io.tmpdir=/tmp", "-jar", "/app/app.jar"]
