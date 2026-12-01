package cn.boommanpro.gaia.workflow.app.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * {@link WorkflowFieldSuggestionService#sanitizeCode(String)} 回归测试：
 * 确认 camelCase / PascalCase / snake_case / kebab-case / 空格均规范为 lowerCamelCase，
 * 不再把后续单词首字母误压为小写。
 */
class WorkflowFieldSuggestionServiceTest {

    @Test
    void sanitizeCodePreservesLowerCamelCase() {
        assertEquals("crossBorderOrderRiskAssessment",
            WorkflowFieldSuggestionService.sanitizeCode("crossBorderOrderRiskAssessment"));
        assertEquals("orderRiskAssessment",
            WorkflowFieldSuggestionService.sanitizeCode("OrderRiskAssessment"));
        assertEquals("dailyAiMorningReport",
            WorkflowFieldSuggestionService.sanitizeCode("daily_ai_morning_report"));
        assertEquals("customerReviewSentiment",
            WorkflowFieldSuggestionService.sanitizeCode("customer-review-sentiment"));
        assertEquals("orderRiskCheck",
            WorkflowFieldSuggestionService.sanitizeCode("Order risk check"));
        assertEquals("aiReportV2",
            WorkflowFieldSuggestionService.sanitizeCode("AIReportV2"));
        assertNull(WorkflowFieldSuggestionService.sanitizeCode(""));
        assertNull(WorkflowFieldSuggestionService.sanitizeCode("123invalid"));
    }
}
