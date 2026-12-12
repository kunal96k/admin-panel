package com.tts.sms.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Option item for the Excel-style Due Date column multi-checkbox filter.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DueDateFilterOptionDTO {

    private String value; // e.g., "2026", "-", "NOT_SET"

    private String label; // e.g., "2026", "-", "Not Set"

    private String type;  // "YEAR" or "SPECIAL"

    private Long count;
}
