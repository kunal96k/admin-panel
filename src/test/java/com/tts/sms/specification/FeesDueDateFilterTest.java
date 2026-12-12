package com.tts.sms.specification;

import com.tts.sms.controller.FeesManagerController;
import com.tts.sms.dto.DueDateFilterOptionDTO;
import com.tts.sms.dto.FeesSearchDTO;
import com.tts.sms.dto.FeesSummaryDTO;
import com.tts.sms.model.FeeInstallment;
import com.tts.sms.model.Fees;
import com.tts.sms.service.FeesManagerService;
import jakarta.persistence.criteria.*;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.http.ResponseEntity;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FeesDueDateFilterTest {

    @Test
    @SuppressWarnings("unchecked")
    void testSpecification_ParsesYearsDashAndNotSet() {
        Root<Fees> root = mock(Root.class, Answers.RETURNS_DEEP_STUBS);
        CriteriaQuery<Fees> query = mock(CriteriaQuery.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class, Answers.RETURNS_DEEP_STUBS);
        Subquery<LocalDate> subquery = mock(Subquery.class, Answers.RETURNS_DEEP_STUBS);
        Root<FeeInstallment> instRoot = mock(Root.class, Answers.RETURNS_DEEP_STUBS);

        when(query.subquery(LocalDate.class)).thenReturn(subquery);
        when(subquery.from(FeeInstallment.class)).thenReturn(instRoot);

        Expression<Integer> yearExpr = mock(Expression.class);
        when(cb.function(eq("YEAR"), eq(Integer.class), any())).thenReturn(yearExpr);

        FeesSearchDTO dto = FeesSearchDTO.builder()
                .dueDateFilters(Arrays.asList("2026", "2023", "-", "NOT_SET", "invalid", "2026"))
                .build();

        Predicate result = FeesSpecifications.getSearchSpecification(dto).toPredicate(root, query, cb);

        assertNotNull(result);
        verify(query, times(1)).subquery(LocalDate.class);
        verify(cb).lessThanOrEqualTo(any(), eq(0.01));
        verify(cb).function(eq("YEAR"), eq(Integer.class), any());
        verify(yearExpr).in(Arrays.asList(2026, 2023));
    }

    @Test
    @SuppressWarnings("unchecked")
    void testSpecification_OnlyDashSkipsInstallmentSubquery() {
        Root<Fees> root = mock(Root.class, Answers.RETURNS_DEEP_STUBS);
        CriteriaQuery<Fees> query = mock(CriteriaQuery.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class, Answers.RETURNS_DEEP_STUBS);

        FeesSearchDTO dto = FeesSearchDTO.builder()
                .dueDateFilters(List.of("-"))
                .build();

        Predicate result = FeesSpecifications.getSearchSpecification(dto).toPredicate(root, query, cb);

        assertNotNull(result);
        verify(query, never()).subquery(LocalDate.class);
        verify(cb).lessThanOrEqualTo(any(), eq(0.01));
    }

    @Test
    void testController_PassesDueDateFiltersToSearchExportAndOptions() {
        FeesManagerService service = mock(FeesManagerService.class);
        FeesManagerController controller = new FeesManagerController(service);

        List<DueDateFilterOptionDTO> mockOptions = List.of(
                DueDateFilterOptionDTO.builder().value("2026").label("2026").type("YEAR").count(436L).build(),
                DueDateFilterOptionDTO.builder().value("-").label("-").type("SPECIAL").count(6774L).build(),
                DueDateFilterOptionDTO.builder().value("NOT_SET").label("Not Set").type("SPECIAL").count(12L).build()
        );
        when(service.getDueDateFilterOptions()).thenReturn(mockOptions);
        when(service.searchFees(any())).thenReturn(new PageImpl<>(Collections.emptyList()));
        when(service.getAllFeesForExport(any())).thenReturn(Collections.emptyList());

        ResponseEntity<List<DueDateFilterOptionDTO>> optionsResp = controller.getDueDateFilterOptions();
        assertEquals(3, optionsResp.getBody().size());

        List<String> selectedFilters = List.of("2026", "NOT_SET");
        ResponseEntity<Page<FeesSummaryDTO>> searchResp = controller.getAllFees(
                0, 25, null, null, null, null,
                null, null, null, null,
                null, null, null, null,
                null, null, selectedFilters, "createdAt", "DESC");
        assertNotNull(searchResp.getBody());

        ArgumentCaptor<FeesSearchDTO> searchCaptor = ArgumentCaptor.forClass(FeesSearchDTO.class);
        verify(service).searchFees(searchCaptor.capture());
        assertEquals(selectedFilters, searchCaptor.getValue().getDueDateFilters());

        controller.getAllFeesForExport(
                null, null, null, null,
                null, null, null, null,
                null, null, null, null,
                null, null, selectedFilters, "admissionDate", "DESC");

        ArgumentCaptor<FeesSearchDTO> exportCaptor = ArgumentCaptor.forClass(FeesSearchDTO.class);
        verify(service).getAllFeesForExport(exportCaptor.capture());
        assertEquals(selectedFilters, exportCaptor.getValue().getDueDateFilters());
        assertEquals("admissionDate", exportCaptor.getValue().getSortBy());
    }
}
