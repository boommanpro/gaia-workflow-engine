/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

import { registryIcon } from '../node-visuals';
import { formMeta } from './form-meta';
import { generateValidId } from '../utils';
import { WorkflowNodeType } from '../constants';
import { FlowNodeRegistry } from '../../typings';
import { cloneDefaultData } from '../../agent/node-templates';

export const ApprovalNodeRegistry: FlowNodeRegistry = {
  type: WorkflowNodeType.Approval,
  info: {
    icon: registryIcon(WorkflowNodeType.Approval),
    description:
      'Human-in-the-loop: pause the run here, wait for approve/reject, then continue from this node.',
  },
  meta: {
    defaultPorts: [{ type: 'input' }],
    // 输出进变量引擎（true/false/approved/comment/editedInput/decisionSource），
    // 端口随 outputs 派生——与 condition 的动态端口同机制
    useDynamicPort: true,
    expandable: false,
    size: {
      width: 300,
      height: 210,
    },
  },
  formMeta,
  onAdd() {
    return {
      id: generateValidId('approval', 5),
      type: 'approval',
      data: cloneDefaultData('approval'),
    };
  },
};
