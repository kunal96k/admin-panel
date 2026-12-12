package com.tts.sms.service;

import com.tts.sms.dto.DueDateFilterOptionDTO;
import com.tts.sms.dto.FeesSearchDTO;
import com.tts.sms.dto.FeesSummaryDTO;
import com.tts.sms.model.Admission;
import com.tts.sms.model.FeeCollection;
import com.tts.sms.model.FeeReceipt;
import com.tts.sms.model.FeeRefund;
import com.tts.sms.model.Fees;
import com.tts.sms.repository.AdmissionRepository;
import com.tts.sms.repository.FeeCollectionRepository;
import com.tts.sms.repository.FeeInstallmentRepository;
import com.tts.sms.repository.FeeReceiptRepository;
import com.tts.sms.repository.FeeRefundRepository;
import com.tts.sms.repository.FeesRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class FeesManagerServiceTest {

    @Mock
    private AdmissionRepository admissionRepository;
    @Mock
    private FeesRepository feesRepository;
    @Mock
    private FeeReceiptRepository feeReceiptRepository;
    @Mock
    private FeeRefundRepository feeRefundRepository;
    @Mock
    private FeeCollectionRepository feeCollectionRepository;
    @Mock
    private FeeInstallmentRepository feeInstallmentRepository;

    @InjectMocks
    private FeesManagerService feesManagerService;

    @BeforeEach
    void setUp() {
        MockitoAnnotations.openMocks(this);
    }

    @Test
    void testRecalculateFeesFromTransactions_NewStudent() {
        String regNo = "REG1001";
        
        List<FeeReceipt> receipts = new ArrayList<>();
        FeeReceipt receipt = new FeeReceipt();
        receipt.setAmountReceived(8000.0);
        receipts.add(receipt);
        
        when(feeReceiptRepository.findByRegistrationNumberAndIsDeletedFalseOrderByReceiptDateDesc(regNo))
                .thenReturn(receipts);
        when(feeRefundRepository.findByRegistrationNumberAndIsDeletedFalseOrderByRefundDateDesc(regNo))
                .thenReturn(Collections.emptyList());

        Fees fees = new Fees();
        fees.setRegistrationNumber(regNo);
        fees.setTotalFees(35000.0);
        
        when(feesRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Optional.of(fees));

        feesManagerService.recalculateFeesFromTransactions(regNo);

        assertEquals(8000.0, fees.getTotalPaid());
        assertEquals(27000.0, fees.getFeesDue());
        verifyNoInteractions(feeCollectionRepository);
    }

    @Test
    void testRecalculateFeesFromTransactions_OldStudent() {
        String regNo = "7042"; // does not start with REG
        
        List<FeeReceipt> receipts = new ArrayList<>();
        FeeReceipt receipt = new FeeReceipt();
        receipt.setAmountReceived(8000.0);
        receipts.add(receipt);
        
        when(feeReceiptRepository.findByRegistrationNumberAndIsDeletedFalseOrderByReceiptDateDesc(regNo))
                .thenReturn(receipts);
        when(feeRefundRepository.findByRegistrationNumberAndIsDeletedFalseOrderByRefundDateDesc(regNo))
                .thenReturn(Collections.emptyList());

        Fees fees = new Fees();
        fees.setRegistrationNumber(regNo);
        fees.setMobile("7620058049");
        fees.setTotalFees(35000.0);
        
        when(feesRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Optional.of(fees));

        List<FeeCollection> oldCollections = new ArrayList<>();
        FeeCollection fc1 = new FeeCollection();
        fc1.setPaidFees(12500.0);
        oldCollections.add(fc1);
        FeeCollection fc2 = new FeeCollection();
        fc2.setPaidFees(12500.0);
        oldCollections.add(fc2);

        when(feeCollectionRepository.findByMobileNoAndIsDeletedFalse("7620058049"))
                .thenReturn(oldCollections);

        feesManagerService.recalculateFeesFromTransactions(regNo);

        // grossTotalPaid = 8000 + 12500 + 12500 = 33000
        assertEquals(33000.0, fees.getTotalPaid());
        assertEquals(2000.0, fees.getFeesDue());
    }

    @Test
    @SuppressWarnings("unchecked")
    void testGetAllFeesForExport_OrderedByAdmissionDateDesc() {
        Fees oldImportedIn2026 = Fees.builder()
                .id(900L)
                .admissionId(null)
                .registrationNumber("1001")
                .studentName("Legacy Student")
                .totalFees(10000.0)
                .totalPaid(10000.0)
                .feesDue(0.0)
                .build();

        Fees newerByDateLowerId = Fees.builder()
                .id(800L)
                .admissionId(50L)
                .registrationNumber("REG8635")
                .studentName("Same Date Older Adm")
                .totalFees(15000.0)
                .totalPaid(15000.0)
                .feesDue(0.0)
                .build();

        Fees newerByDateHigherId = Fees.builder()
                .id(801L)
                .admissionId(51L)
                .registrationNumber("REG8636")
                .studentName("Same Date Newer Adm")
                .totalFees(15000.0)
                .totalPaid(15000.0)
                .feesDue(0.0)
                .build();

        Fees newestAdmission = Fees.builder()
                .id(750L)
                .admissionId(60L)
                .registrationNumber("REG8646")
                .studentName("Newest Student")
                .totalFees(20000.0)
                .totalPaid(20000.0)
                .feesDue(0.0)
                .build();

        Fees missingAdmission = Fees.builder()
                .id(999L)
                .admissionId(null)
                .registrationNumber("ORPHAN")
                .studentName("No Admission Match")
                .totalFees(5000.0)
                .totalPaid(5000.0)
                .feesDue(0.0)
                .build();

        when(feesRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(Arrays.asList(missingAdmission, oldImportedIn2026, newerByDateLowerId, newestAdmission, newerByDateHigherId));

        when(admissionRepository.findAllAdmissionIdRegNoAndDates()).thenReturn(Arrays.asList(
                new Object[]{10L, "1001", LocalDate.of(2022, 5, 10)},
                new Object[]{50L, "REG8635", LocalDate.of(2026, 11, 19)},
                new Object[]{51L, "REG8636", LocalDate.of(2026, 11, 19)},
                new Object[]{60L, "REG8646", LocalDate.of(2026, 11, 28)}
        ));

        FeesSearchDTO searchDTO = FeesSearchDTO.builder()
                .sortBy("admissionDate")
                .sortDirection("DESC")
                .build();

        List<FeesSummaryDTO> result = feesManagerService.getAllFeesForExport(searchDTO);

        assertEquals(5, result.size());
        assertEquals("REG8646", result.get(0).getRegistrationNumber());
        assertEquals(LocalDate.of(2026, 11, 28), result.get(0).getAdmissionDate());

        assertEquals("REG8636", result.get(1).getRegistrationNumber());
        assertEquals("REG8635", result.get(2).getRegistrationNumber());

        assertEquals("1001", result.get(3).getRegistrationNumber());
        assertEquals(10L, result.get(3).getAdmissionId());
        assertEquals(LocalDate.of(2022, 5, 10), result.get(3).getAdmissionDate());

        assertEquals("ORPHAN", result.get(4).getRegistrationNumber());
        assertNull(result.get(4).getAdmissionDate());
    }

    @Test
    @SuppressWarnings("unchecked")
    void testGetAllFeesForExport_OrderedByAdmissionDateAsc() {
        Fees f2026 = Fees.builder().id(2L).admissionId(2L).registrationNumber("REG2")
                .studentName("New").totalFees(1000.0).totalPaid(1000.0).feesDue(0.0).build();
        Fees f2022 = Fees.builder().id(1L).admissionId(1L).registrationNumber("REG1")
                .studentName("Old").totalFees(1000.0).totalPaid(1000.0).feesDue(0.0).build();

        when(feesRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(Arrays.asList(f2026, f2022));
        when(admissionRepository.findAllAdmissionIdRegNoAndDates()).thenReturn(Arrays.asList(
                new Object[]{1L, "REG1", LocalDate.of(2022, 1, 15)},
                new Object[]{2L, "REG2", LocalDate.of(2026, 11, 1)}
        ));

        FeesSearchDTO searchDTO = FeesSearchDTO.builder()
                .sortBy("admissionDate")
                .sortDirection("ASC")
                .build();

        List<FeesSummaryDTO> result = feesManagerService.getAllFeesForExport(searchDTO);

        assertEquals(2, result.size());
        assertEquals("REG1", result.get(0).getRegistrationNumber());
        assertEquals("REG2", result.get(1).getRegistrationNumber());
    }

    @Test
    void testGetDueDateFilterOptions_OrdersYearsDescAndSpecialsLast() {
        when(feesRepository.findDistinctDueDateBuckets()).thenReturn(Arrays.asList(
                new Object[]{"2021", 52L},
                new Object[]{"NOT_SET", 12L},
                new Object[]{"2026", 436L},
                new Object[]{"-", 6774L},
                new Object[]{"2023", 107L}
        ));

        List<DueDateFilterOptionDTO> options = feesManagerService.getDueDateFilterOptions();

        assertEquals(5, options.size());
        assertEquals("2026", options.get(0).getValue());
        assertEquals("YEAR", options.get(0).getType());
        assertEquals(436L, options.get(0).getCount());

        assertEquals("2023", options.get(1).getValue());
        assertEquals("2021", options.get(2).getValue());

        assertEquals("-", options.get(3).getValue());
        assertEquals("-", options.get(3).getLabel());
        assertEquals("SPECIAL", options.get(3).getType());
        assertEquals(6774L, options.get(3).getCount());

        assertEquals("NOT_SET", options.get(4).getValue());
        assertEquals("Not Set", options.get(4).getLabel());
        assertEquals("SPECIAL", options.get(4).getType());
        assertEquals(12L, options.get(4).getCount());
    }
}
