FROM maven:3.9-eclipse-temurin-21 AS build

WORKDIR /workspace/apps/api/gaia-workflow
COPY apps/api/gaia-workflow/ /workspace/apps/api/gaia-workflow/
RUN mvn -B -pl gaia-workflow-app -am package -DskipTests

# 运行时必须 JDK 21+（非 JRE）：代码节点由后端进程内 ToolProvider.getSystemJavaCompiler()
# 以 -source 21 现场编译（JavaCompiler.java），JDK 17 编译器不支持 release 21，
# 17-jre 基镜像下 Java 代码节点必然编译失败（2026-12-12 提案修正项）。
FROM eclipse-temurin:21-jre-jammy

RUN apt-get update \
    && apt-get install --no-install-recommends -y curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system gaia \
    && useradd --system --gid gaia --home-dir /data --create-home gaia \
    && chown gaia:gaia /data

COPY --from=build /workspace/apps/api/gaia-workflow/gaia-workflow-app/target/gaia-workflow-app-0.0.1-SNAPSHOT.jar /opt/gaia/app.jar

WORKDIR /data
USER gaia

EXPOSE 48080
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=12 \
  CMD curl --fail --silent http://localhost:48080/api/health || exit 1

ENTRYPOINT ["java", "-jar", "/opt/gaia/app.jar"]
