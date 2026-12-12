package cn.boommanpro.gaia.workflow.base.model;

import java.util.Map;

/**
 * 可挂起节点契约（2026-12-12 HITL）——执行体可在运行中调
 * {@code chain.suspend(this)} 请求挂起、等待外部决策后从原节点续跑。
 *
 * <p>引擎只负责挂起/续跑机制；审批记录、超时与恢复编排属于应用层
 * （WorkflowApprovalService），通过本接口读取挂起节点的展示与配置信息，
 * 避免 infra 节点反向依赖 app 服务（依赖方向：app → infra → base）。</p>
 */
public interface SuspendableNode {

    /** 审批卡标题（缺省时应用层回退节点 name）。 */
    String suspendTitle();

    /** 挂起时已求值的待审内容（审批卡正文；无则空 Map）。 */
    Map<String, Object> suspendPayload();

    /** 超时秒数；0 = 不限时（应用层默认）。 */
    long suspendTimeoutSeconds();

    /** 超时策略：auto_pass / auto_reject；不限时时无意义。 */
    String suspendTimeoutPolicy();

    /** 是否允许审批人修改后输入（回填 decision.editedInput）。 */
    boolean suspendAllowEditInput();
}
