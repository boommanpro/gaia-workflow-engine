package cn.boommanpro.gaia.workflow.app.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("MartLLM 厂商的思考参数映射")
class ThinkingParamPlannerMartLlmTest {

    private final ThinkingParamPlanner planner = new ThinkingParamPlanner();

    @ParameterizedTest
    @ValueSource(strings = {"low", "medium", "high"})
    @DisplayName("低/中/高：直接传 reasoning_effort，不按模型名套用 GLM 的 budget")
    void levelsAreSentAsReasoningEffort(String level) {
        ThinkingParamPlanner.Plan plan = planner.plan("martllm", "z-ai/glm-5.3", level);

        assertTrue(plan.supported);
        assertEquals(level, plan.reasoningEffort);
        assertNull(plan.budgetTokens);
    }

    @ParameterizedTest
    @ValueSource(strings = {"auto", "off"})
    @DisplayName("auto 与 off：不发送任何思考参数")
    void autoAndOffSendNothing(String level) {
        ThinkingParamPlanner.Plan plan = planner.plan("martllm", "z-ai/glm-5.3", level);

        assertNull(plan.reasoningEffort);
        assertNull(plan.budgetTokens);
    }

    @Test
    @DisplayName("off：说明里如实告知未发送参数")
    void offSaysThatNothingIsSent() {
        assertFalse(planner.plan("martllm", "z-ai/glm-5.3", "off").note.isEmpty());
    }
}
