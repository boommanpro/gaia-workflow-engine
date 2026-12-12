package cn.boommanpro.gaia.workflow.app.controller.approval;

import cn.boommanpro.gaia.workflow.infra.manage.entity.WorkflowApproval;
import cn.boommanpro.gaia.workflow.app.service.ApprovalOrchestrator;
import cn.hutool.json.JSONUtil;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * HITL 审批面（2026-12-12 审批节点提案 C/D）。
 * 管理面端点：登录开启后由 AuthInterceptor 拦截（/api/** 通用面，无需单独登记）。
 * 错误文案不区分「不存在/已决策」细节之外的凭证信息（P-06）。
 */
@RestController
@RequestMapping("api/approval")
@CrossOrigin(origins = "*", allowCredentials = "false", allowedHeaders = "*",
    methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.OPTIONS})
public class ApprovalController {

    private final ApprovalOrchestrator approvalOrchestrator;

    public ApprovalController(ApprovalOrchestrator approvalOrchestrator) {
        this.approvalOrchestrator = approvalOrchestrator;
    }

    /** 待审批列表（审批中心 / Tray 轮询数据源；cap 100） */
    @GetMapping("pending")
    public Map<String, Object> pending() {
        List<Map<String, Object>> items = new ArrayList<>();
        for (WorkflowApproval approval : approvalOrchestrator.listPending()) {
            items.add(toCard(approval));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("items", items);
        result.put("total", items.size());
        return result;
    }

    /** 全量分页（status 可选过滤：pending/approved/rejected） */
    @GetMapping
    public Page<WorkflowApproval> list(@RequestParam(required = false) String status,
                                       @RequestParam(defaultValue = "1") int page,
                                       @RequestParam(defaultValue = "20") int size) {
        return approvalOrchestrator.listAll(status, page, size);
    }

    /**
     * 审批决策并恢复续跑。
     * body: {decision: "approve"|"reject", comment?, editedInput?}
     * 幂等：非 pending 返回当前状态，不重复派发。
     */
    @PostMapping("{approvalId}/decision")
    public Map<String, Object> decide(@PathVariable String approvalId,
                                      @RequestBody Map<String, Object> body) {
        String decision = body.get("decision") != null ? body.get("decision").toString() : "";
        if (!"approve".equals(decision) && !"reject".equals(decision)) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.BAD_REQUEST, "decision 必须是 approve 或 reject");
        }
        String comment = body.get("comment") != null ? body.get("comment").toString() : null;
        String editedInput = body.get("editedInput") != null ? body.get("editedInput").toString() : null;
        return approvalOrchestrator.decide(approvalId, "approve".equals(decision),
            comment, editedInput, cn.boommanpro.gaia.workflow.infra.extend.node.approval.ApprovalNode.SOURCE_USER);
    }

    /** 审批卡视图（content_json 解析展开；不含链状态快照/schema 等内部字段） */
    private Map<String, Object> toCard(WorkflowApproval approval) {
        Map<String, Object> card = new LinkedHashMap<>();
        card.put("approvalId", approval.getId());
        card.put("taskId", approval.getTaskId());
        card.put("nodeId", approval.getNodeId());
        card.put("workflowCode", approval.getWorkflowCode());
        card.put("title", approval.getTitle());
        card.put("prompt", approval.getPrompt());
        if (approval.getContentJson() != null) {
            try {
                card.put("content", JSONUtil.parseObj(approval.getContentJson()));
            } catch (Exception ignore) {
                card.put("content", null);
            }
        }
        card.put("status", approval.getStatus());
        card.put("allowEditInput", Boolean.TRUE.equals(approval.getAllowEditInput()));
        card.put("timeoutSeconds", approval.getTimeoutSeconds());
        card.put("timeoutPolicy", approval.getTimeoutPolicy());
        card.put("expiresAt", approval.getExpiresAt());
        card.put("createdAt", approval.getCreatedAt());
        return card;
    }
}
