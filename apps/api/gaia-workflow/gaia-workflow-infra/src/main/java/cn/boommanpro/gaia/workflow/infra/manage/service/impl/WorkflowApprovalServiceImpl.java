package cn.boommanpro.gaia.workflow.infra.manage.service.impl;

import cn.boommanpro.gaia.workflow.infra.manage.entity.WorkflowApproval;
import cn.boommanpro.gaia.workflow.infra.manage.mapper.WorkflowApprovalMapper;
import cn.boommanpro.gaia.workflow.infra.manage.service.WorkflowApprovalService;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import org.springframework.stereotype.Service;

/** HITL 审批记录服务实现（2026-12-12 审批节点提案） */
@Service
public class WorkflowApprovalServiceImpl extends ServiceImpl<WorkflowApprovalMapper, WorkflowApproval>
        implements WorkflowApprovalService {
}
