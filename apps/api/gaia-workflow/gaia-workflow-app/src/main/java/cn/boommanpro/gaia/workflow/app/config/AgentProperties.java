package cn.boommanpro.gaia.workflow.app.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Agent 配置（application.yml 默认值，可被数据库 agent_config 表覆盖）
 */
@Data
@Component
@ConfigurationProperties(prefix = "agent")
public class AgentProperties {

    private Llm llm = new Llm();
    private Ark ark = new Ark();
    private AsService asService = new AsService();
    private Run run = new Run();
    private Security security = new Security();

    /**
     * 对外端点鉴权（实例级）。与工作流级 key（gaia_workflow_api 表，/api/v1/wf）互补：
     * 这里管控制面（/mcp/gaia/** 等对外暴露端点）的 X-API-Key。
     */
    @Data
    public static class Security {
        /**
         * 实例级 API Key，逗号分隔可配多个（env GAIA_API_KEY）。空 = 不鉴权
         * （本地/desktop 单机信任模式）；配置后 /mcp/gaia/** 必须携带匹配的 X-API-Key。
         */
        private String apiKeys = "";
    }

    @Data
    public static class Llm {
        private String apiHost = "http://localhost:1234/v1";
        private String apiKey = "sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
        private String model = "qwen/qwen3-4b-2507";
        private double temperature = 0.5;
        /** 最大输出 token 数（0 表示不限制） */
        private int maxTokens = 4096;
        /** 模型上下文窗口大小（用于历史消息截断参考） */
        private int contextWindow = 32768;
        /**
         * 脚本化模型（mock LLM）：true 时引擎不再调用真实端点，按 scriptedResource
         * 的录制轨迹逐次回放 —— 全链路测试验收零 LLM 依赖（dsh trajectory-replay 同款）。
         */
        private boolean scripted = false;
        /** 脚本化模型的轨迹脚本（classpath: 或文件路径） */
        private String scriptedResource = "classpath:agent/scripted-trajectory.json";

        /** 模型调用重试（框架 ExecutionConfig 参数全量透出，调参主场景是免费模型 429 限流风暴） */
        private Retry retry = new Retry();
    }

    /**
     * 模型调用重试策略。框架只有单一指数退避曲线（不解析 Retry-After、不区分错误类型），
     * 免费活动模型的 429 全局限流（free_campaign_global_limit）只能靠拉长曲线硬扛：
     * 默认 8 次尝试、1s 起步、45s 封顶，累计退避约 2 分钟（2026-11-04 会话 96ba4201
     * 两轮 Retries exhausted 4/4 的实证：旧默认 5 次/500ms/10s 总窗口仅约 8 秒）。
     */
    @Data
    public static class Retry {
        /** 总尝试次数（含首次调用；框架日志显示为 attempt N/(maxAttempts-1)），≥1 */
        private int maxAttempts = 8;
        /** 首次退避（毫秒），之后按 backoffMultiplier 指数递增 */
        private long initialBackoffMs = 1000;
        /** 单次退避上限（毫秒） */
        private long maxBackoffMs = 45000;
        /** 退避倍率（≥1） */
        private double backoffMultiplier = 2.0;
        /** 单次模型调用超时（毫秒） */
        private long timeoutMs = 300000;
    }

    /**
     * 失控防护（自然停止的安全网，区别于旧版轮次硬截断）：
     * 弱模型实测会以略微不同的参数绕过复读护栏无限循环（2026-10-10 实测 105 轮）。
     * 触发条件后不砍 run，而是收走工具清单 + 指令模型用正文收尾（收尾轮）。
     */
    @Data
    public static class Run {
        /**
         * 轮次护栏：达到后进入收尾轮（收走工具 + 正文总结）。纯预算兜底——空转形态
         * （同参复读 / 同目标微调 / 序列循环 / 整轮纯读）各有专门护栏在更早识别并终止。
         * 100 = 完整建流任务（14+ 节点、逐节点配置、整流试跑、两个测试用例、总结）的富余量：
         * 2026-10-24 会话 b6e34195 实证 30 轮把进行到一半的任务拦腰截断，60 轮在刚建完、
         * 尚未写测试用例时触顶，80 轮在模型走弯路（配置写法试错）的轮次里仍差一步。
         */
        private int runawayTurnCeiling = 100;
        /** 连续无进展轮护栏：连续 N 轮没有任何工具成功即收尾 */
        private int noProgressTurnLimit = 8;
        /** 跨 run 历史压缩触发线（相对 contextWindow 的百分比；DB model.compaction 可在线覆盖） */
        private int compactionThresholdPercent = 80;
        /**
         * run 活性看门狗超时（毫秒）：连续 N 毫秒无任何事件（token/工具/llm_end 均算活动）
         * 判定假死 —— 中断 run 线程强制收尾，句柄释放、报错落库。0 = 关闭。
         * 10 分钟默认：深思考模型（reasoning 首 token 前）与长工具（整流试跑）都可能静默数分钟，
         * 阈值必须显著大于 agentscope 传输层单次响应超时（5 分钟），否则误杀慢调用。
         * 背景：2026-12-05 会话 4c83b45d/bcce67c3 实测 4 次 run 全部静默挂死 7.7 小时
         * （本地代理重启后模型端点停滞），期间零事件零报错，前端只看到无限转圈。
         */
        private long livenessTimeoutMs = 600_000;
        /** 静默超过该时长后，看门狗周期性外发 llm_wait 进度事件（前端可显示「仍在执行 Ns」，消除假死感） */
        private long livenessWarnMs = 60_000;
        /** steering 收件箱过期（分钟）：run 收尾链接残留消息时，超过该时长的积压视为对已死
         * run 的迟到回复，丢弃而不是链接执行 —— 否则看门狗击杀僵尸 run 后会把陈年消息突然跑一遍 */
        private int steeringExpiryMinutes = 30;
        /** 运行队列准入阈值：待执行任务数达到该值时直接拒绝（accepted=false + 明确报错）。
         * 队列内任务无任何反馈，是「聊天假死而列表正常」的形态之一；收窄队列让拒绝发生在
         * 用户发消息的那一刻，而不是无限排队。 */
        private int queueRejectThreshold = 8;
    }

    /**
     * 火山方舟 Managed Agents 接入配置（application.yml 兜底，可被 agent_config 的
     * provider_config:ark 覆盖）。engine=ark 的 Agent 运行时从这里取连接参数。
     */
    @Data
    public static class Ark {
        private String baseUrl = "https://ark.cn-beijing.volces.com/api/v3";
        private String apiKey = "";
        /** 云沙箱环境 ID（形如 env-2026...-xxxx），在方舟控制台创建 */
        private String environmentId = "";
        /** 默认模型（创建方舟 Agent 时使用） */
        private String defaultModelId = "";
        /**
         * 默认走方舟托管的 Agent 定义 ID（形如 ark-assistant）。
         * 三要素（apiKey/environmentId/defaultAgentId）齐备时，会话运行默认走方舟引擎；
         * 任一缺失则回退 local 引擎的默认 Agent。
         */
        private String defaultAgentId = "";
        private int connectTimeoutMs = 10000;
        private int readTimeoutMs = 300000;
    }

    /**
     * AgentScope Service（自托管）接入配置（application.yml 兜底，可被 agent_config 的
     * provider_config:as-service 覆盖）。engine=as-service 的 Agent 运行时从这里取连接参数。
     */
    @Data
    public static class AsService {
        /** Service 网关地址（控制台同端口） */
        private String baseUrl = "http://localhost:18080";
        /** 数据面凭据：Application API Key（X-API-Key，targets 需覆盖所用 Agent） */
        private String apiKey = "";
        /**
         * 数据面鉴权方式：admin（默认，用管理面身份 Bearer，自动覆盖按会话新建的 Agent）
         * 或 apiKey（应用凭据 X-API-Key，targets 需显式授权每个 Agent）
         */
        private String authMode = "admin";
        /** 托管 Agent 资源（管理面）登录账号，用于按会话自动同步托管 Agent */
        private String adminUsername = "admin";
        private String adminPassword = "";
        /** 租户 / 命名空间（Service 多租户头） */
        private String tenant = "default";
        private String namespace = "default";
        /** 数据面可见的 Gaia MCP 端点基址（托管 Agent 按会话回连 {@code <mcpPublicUrl>/mcp/gaia/{sessionKey}}） */
        private String mcpPublicUrl = "http://host.docker.internal:48080";
        /** ModelRegistry 模型串（默认走 dataplane 的 DashScope 扩展，可指向协议适配器/官方端点） */
        private String model = "dashscope:qwen-max";
        private int connectTimeoutMs = 10000;
        private int readTimeoutMs = 60000;
    }
}
