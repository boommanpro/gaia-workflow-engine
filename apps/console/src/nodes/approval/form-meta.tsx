/**
 * Copyright (c) 2025 Bytedance Ltd. and/or its affiliates
 * SPDX-License-Identifier: MIT
 */

/**
 * 审批节点（2026-12-12 HITL 提案）：AI 干活、人拍板。
 *
 * 表单 = prompt（必填）/ contentRef / timeoutSeconds / timeoutPolicy / allowEditInput。
 * 输出为固定声明（approved/comment/editedInput/decisionSource + true/false 端口判定），
 * 经 outputs effect 进变量引擎——与 condition 的动态输出同一机制，但 schema 静态
 * 不随配置派生（NC-06 动态输出规则不适用：无派生规则即无双端核对矩阵义务）。
 */
import styled from 'styled-components';
import {
  ASTFactory,
  createEffectFromVariableProvider,
  Field,
  FormMeta,
  FormRenderProps,
  ValidateTrigger,
} from '@flowgram.ai/free-layout-editor';
import { JsonSchemaUtils } from '@flowgram.ai/form-materials';
import { Input, InputNumber, Select, Switch, TextArea } from '@douyinfe/semi-ui';

import { FlowNodeJSON } from '../../typings';
import { useNodeRenderContext } from '../../hooks';
import { FormHeader, FormContent } from '../../form-components';

const FormRow: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({
  label,
  children,
  hint,
}) => (
  <div style={{ padding: '8px 14px' }}>
    <div style={{ fontSize: 12, color: 'var(--g-text-sub, #5d5d5d)', marginBottom: 6 }}>
      {label}
    </div>
    {children}
    {hint ? (
      <div
        style={{
          fontSize: 11,
          color: 'var(--g-text-faint, #b8b8b8)',
          marginTop: 4,
          lineHeight: 1.5,
        }}
      >
        {hint}
      </div>
    ) : null}
  </div>
);

/**
 * 出口端口锚点（true/false 双出边）：动态端口由 DOM [data-port-id] 采集——
 * 表单里不渲染锚点，节点就没有出口（2026-12-12 验收实证）。
 * 定位契约与 condition 的 ConditionPort 一致（absolute 右缘），两行错开纵向位置。
 */
const ApprovalPort = styled.div`
  position: absolute;
  right: -12px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--g-warn, #9a6700);
  border: 2px solid var(--g-bg-raised, #fff);
  box-shadow: 0 0 0 1px var(--g-line, #ececec);
`;

const PortRow: React.FC<{ label: string; portId: string; top: string }> = ({
  label,
  portId,
  top,
}) => (
  <div
    style={{
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '4px 14px',
      fontSize: 11.5,
      color: 'var(--g-text-muted, #8f8f8f)',
    }}
  >
    <span>{label}</span>
    <ApprovalPort data-port-id={portId} data-port-type="output" style={{ top }} />
  </div>
);

const ApprovalInputs: React.FC<{ form: FormRenderProps<FlowNodeJSON>['form'] }> = ({ form }) => {
  const { readonly } = useNodeRenderContext();
  const timeoutSeconds = form.getValueIn('timeoutSeconds') ?? 0;

  return (
    <>
      <FormRow label="审批说明 prompt">
        <Field<string> name="prompt">
          {({ field }) => (
            <TextArea
              {...field}
              readonly={readonly}
              maxCount={500}
              autosize
              rows={2}
              placeholder="告诉审批人要确认什么、通过后会发生什么"
            />
          )}
        </Field>
      </FormRow>
      <FormRow
        label="待审内容引用 contentRef"
        hint="引用表达式，如 llm_1.result；留空则审批卡只展示说明"
      >
        <Field<string> name="contentRef">
          {({ field }) => <Input {...field} readonly={readonly} placeholder="llm_1.result" />}
        </Field>
      </FormRow>
      <FormRow
        label="超时（秒，0 = 不限时）"
        hint={timeoutSeconds > 0 ? undefined : '不限时：审批将一直等待人工处理'}
      >
        <Field<number> name="timeoutSeconds">
          {({ field }) => (
            <InputNumber
              value={field.value}
              onChange={(v) => field.onChange(typeof v === 'number' ? v : 0)}
              disabled={readonly}
              min={0}
              max={2592000}
              step={60}
              style={{ width: '100%' }}
            />
          )}
        </Field>
      </FormRow>
      {timeoutSeconds > 0 ? (
        <FormRow label="超时策略">
          <Select<string>
            value={form.getValueIn('timeoutPolicy') || 'auto_pass'}
            onChange={(v) => form.setValueIn('timeoutPolicy', String(v))}
            disabled={readonly}
            style={{ width: '100%' }}
            optionList={[
              { value: 'auto_pass', label: '到期自动通过' },
              { value: 'auto_reject', label: '到期自动拒绝' },
            ]}
          />
        </FormRow>
      ) : null}
      <FormRow
        label="允许修改后输入"
        hint="审批人可在通过时填写 editedInput，下游引用 approval.editedInput"
      >
        <Field<boolean> name="allowEditInput">
          {({ field }) => (
            <Switch {...field} disabled={readonly} checked={field.value === true} size="small" />
          )}
        </Field>
      </FormRow>
      <div
        style={{
          borderTop: '1px solid var(--g-line, #ececec)',
          marginTop: 4,
          paddingTop: 2,
        }}
      >
        <PortRow label="通过 true →" portId="true" top="6px" />
        <PortRow label="拒绝 false →" portId="false" top="calc(100% - 14px)" />
      </div>
    </>
  );
};

const renderForm = ({ form }: FormRenderProps<FlowNodeJSON>) => (
  <>
    <FormHeader />
    <FormContent>
      <ApprovalInputs form={form} />
    </FormContent>
  </>
);

const approvalOutputsEffect = createEffectFromVariableProvider({
  parse: (outputs: any, ctx) => [
    ASTFactory.createVariableDeclaration({
      key: `${ctx.node.id}`,
      meta: {
        title: ctx.node.form?.getValueIn('title') || ctx.node.id,
        icon: ctx.node.getNodeRegistry().info?.icon,
      },
      type: JsonSchemaUtils.schemaToAST(outputs),
    }),
  ],
});

export const formMeta: FormMeta<FlowNodeJSON> = {
  render: renderForm,
  validateTrigger: ValidateTrigger.onChange,
  validate: {
    title: ({ value }: { value: string }) => (value ? undefined : 'Title is required'),
    prompt: ({ value }: { value: string }) => (value ? undefined : '审批说明必填'),
  },
  effect: {
    outputs: [...approvalOutputsEffect],
  },
};
