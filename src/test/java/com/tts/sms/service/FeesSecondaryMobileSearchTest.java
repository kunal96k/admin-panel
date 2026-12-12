package com.tts.sms.service;

import com.tts.sms.dto.AdmissionSearchDTO;
import com.tts.sms.dto.FeeReceiptResponseDTO;
import com.tts.sms.dto.FeesSearchDTO;
import com.tts.sms.model.Admission;
import com.tts.sms.model.CombinedFeeCollection;
import com.tts.sms.model.FeeCollection;
import com.tts.sms.model.FeeReceipt;
import com.tts.sms.model.Fees;
import com.tts.sms.repository.AdmissionRepository;
import com.tts.sms.repository.FeeCollectionRepository;
import com.tts.sms.repository.FeeInstallmentRepository;
import com.tts.sms.repository.FeeReceiptRepository;
import com.tts.sms.repository.FeeRefundRepository;
import com.tts.sms.repository.FeesRepository;
import com.tts.sms.specification.AdmissionSpecifications;
import com.tts.sms.specification.CombinedFeeCollectionSpecifications;
import com.tts.sms.specification.FeesSpecifications;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FeesSecondaryMobileSearchTest {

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
    @SuppressWarnings("unchecked")
    void getReceiptsByRegNo_IncludesOldReceiptMatchedBySecondaryMobile() {
        String regNo = "7279";

        Fees fees = Fees.builder()
                .id(5145L)
                .registrationNumber(regNo)
                .studentName("BHUMI KISHORBHAI JADAV")
                .mobile("9712656699")
                .totalFees(20000.0)
                .totalPaid(20000.0)
                .feesDue(0.0)
                .build();

        Admission admission = Admission.builder()
                .id(6145L)
                .registrationNumber(regNo)
                .firstName("BHUMI")
                .middleName("KISHORBHAI")
                .lastName("JADAV")
                .mobilePrimary("9712656699")
                .mobileSecondary("9712656658")
                .courses(List.of("CISCO CERTIFIED NETWORK ASSOCIATE"))
                .build();

        FeeReceipt rec181 = FeeReceipt.builder()
                .id(181L)
                .receiptNumber("REC0181")
                .registrationNumber(regNo)
                .receiptDate(LocalDate.of(2026, 2, 12))
                .amountReceived(10000.0)
                .paymentMode("Online")
                .build();

        FeeReceipt rec182 = FeeReceipt.builder()
                .id(182L)
                .receiptNumber("REC0182")
                .registrationNumber(regNo)
                .receiptDate(LocalDate.of(2026, 4, 1))
                .amountReceived(5000.0)
                .paymentMode("Cash")
                .build();

        FeeCollection oldReceiptSecondary = FeeCollection.builder()
                .id(9960L)
                .receiptNo("13229")
                .registrationNumber(null)
                .studentName("BHUMI KISHORBHAI JADAV")
                .mobileNo("9712656658")
                .paidFees(5000.0)
                .receiptDate(LocalDate.of(2026, 1, 22))
                .paymentMode("Online")
                .build();

        FeeCollection samePhoneDifferentStudent = FeeCollection.builder()
                .id(9999L)
                .receiptNo("13230")
                .registrationNumber(null)
                .studentName("ROHAN SHARMA")
                .mobileNo("9712656658")
                .paidFees(3000.0)
                .receiptDate(LocalDate.of(2026, 1, 23))
                .paymentMode("Cash")
                .build();

        FeeCollection otherRegNoCollection = FeeCollection.builder()
                .id(9998L)
                .receiptNo("13200")
                .registrationNumber("7280")
                .studentName("BHUMI KISHORBHAI JADAV")
                .mobileNo("9712656658")
                .paidFees(1000.0)
                .receiptDate(LocalDate.of(2026, 1, 20))
                .paymentMode("Cash")
                .build();

        when(feeReceiptRepository.findByRegistrationNumberAndIsDeletedFalseOrderByReceiptDateDesc(regNo))
                .thenReturn(Arrays.asList(rec182, rec181));
        when(feesRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Optional.of(fees));
        when(admissionRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(admission);
        when(feeCollectionRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Collections.emptyList());
        when(feeCollectionRepository.findByMobileNoInAndIsDeletedFalse(anyList()))
                .thenReturn(Arrays.asList(oldReceiptSecondary, samePhoneDifferentStudent, otherRegNoCollection));

        List<FeeReceiptResponseDTO> results = feesManagerService.getReceiptsByRegNo(regNo);

        ArgumentCaptor<List<String>> mobilesCaptor = ArgumentCaptor.forClass(List.class);
        verify(feeCollectionRepository).findByMobileNoInAndIsDeletedFalse(mobilesCaptor.capture());
        List<String> searchedMobiles = mobilesCaptor.getValue();
        assertTrue(searchedMobiles.contains("9712656699"));
        assertTrue(searchedMobiles.contains("9712656658"));

        assertEquals(3, results.size());
        assertEquals("REC0182", results.get(0).getReceiptNumber());
        assertEquals("REC0181", results.get(1).getReceiptNumber());
        assertEquals("13229", results.get(2).getReceiptNumber());
        assertEquals(5000.0, results.get(2).getAmountReceived());
        assertEquals("Old Imported", results.get(2).getReceiptType());
    }

    @Test
    @SuppressWarnings("unchecked")
    void getReceiptsByRegNo_NormalizesFormattedAndCountryPrefixedMobiles() {
        String regNo = "7279";

        Admission admission = Admission.builder()
                .id(6145L)
                .registrationNumber(regNo)
                .firstName("BHUMI")
                .lastName("JADAV")
                .mobilePrimary("+91 97126-56699")
                .mobileSecondary("+91 97126-56658")
                .build();

        FeeCollection oldReceipt = FeeCollection.builder()
                .id(9960L)
                .receiptNo("13229")
                .studentName("BHUMI JADAV")
                .mobileNo("9712656658")
                .paidFees(5000.0)
                .receiptDate(LocalDate.of(2026, 1, 22))
                .build();

        when(feeReceiptRepository.findByRegistrationNumberAndIsDeletedFalseOrderByReceiptDateDesc(regNo))
                .thenReturn(Collections.emptyList());
        when(feesRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Optional.empty());
        when(admissionRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(admission);
        when(feeCollectionRepository.findByRegistrationNumberAndIsDeletedFalse(regNo))
                .thenReturn(Collections.emptyList());
        when(feeCollectionRepository.findByMobileNoInAndIsDeletedFalse(anyList()))
                .thenReturn(List.of(oldReceipt));

        List<FeeReceiptResponseDTO> results = feesManagerService.getReceiptsByRegNo(regNo);

        ArgumentCaptor<List<String>> mobilesCaptor = ArgumentCaptor.forClass(List.class);
        verify(feeCollectionRepository).findByMobileNoInAndIsDeletedFalse(mobilesCaptor.capture());
        List<String> searchedMobiles = mobilesCaptor.getValue();
        assertTrue(searchedMobiles.contains("9712656699"));
        assertTrue(searchedMobiles.contains("9712656658"));
        assertEquals(1, results.size());
        assertEquals("13229", results.get(0).getReceiptNumber());
    }

    @Test
    @SuppressWarnings("unchecked")
    void feesSpecification_SearchesSecondaryMobileInMobileSecAndAllModes() {
        Root<Fees> root = mock(Root.class, Answers.RETURNS_DEEP_STUBS);
        CriteriaQuery<Fees> query = mock(CriteriaQuery.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class, Answers.RETURNS_DEEP_STUBS);
        Subquery<String> admSubquery = mock(Subquery.class, Answers.RETURNS_DEEP_STUBS);
        Root<Admission> admRoot = mock(Root.class, Answers.RETURNS_DEEP_STUBS);

        when(query.subquery(String.class)).thenReturn(admSubquery);
        when(admSubquery.from(Admission.class)).thenReturn(admRoot);

        // 1. MOBILE_SEC searches Admission.mobileSecondary via subquery
        FeesSearchDTO secDto = FeesSearchDTO.builder()
                .searchField("MOBILE_SEC")
                .searchTerm("9712656658")
                .build();
        assertNotNull(FeesSpecifications.getSearchSpecification(secDto).toPredicate(root, query, cb));
        verify(admRoot).get("mobileSecondary");
        verify(admRoot, never()).get("mobilePrimary");

        // 2. ALL with numeric phone searches both mobilePrimary and mobileSecondary
        reset(admRoot, query);
        when(query.subquery(String.class)).thenReturn(admSubquery);
        when(admSubquery.from(Admission.class)).thenReturn(admRoot);

        FeesSearchDTO allDigitsDto = FeesSearchDTO.builder()
                .searchField("ALL")
                .searchTerm("98765 43210")
                .build();
        assertNotNull(FeesSpecifications.getSearchSpecification(allDigitsDto).toPredicate(root, query, cb));
        verify(admRoot, times(1)).get("mobilePrimary");
        verify(admRoot, times(1)).get("mobileSecondary");
        verify(cb, times(4)).like(any(), eq("%9876543210%"));

        // 3. ALL with pure text name skips Admission mobile subquery
        reset(query);
        FeesSearchDTO allNameDto = FeesSearchDTO.builder()
                .searchField("ALL")
                .searchTerm("Bhumi")
                .build();
        assertNotNull(FeesSpecifications.getSearchSpecification(allNameDto).toPredicate(root, query, cb));
        verify(query, never()).subquery(String.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void combinedFeeCollectionSpecification_SearchesBothPrimaryAndSecondaryMobile() {
        Root<CombinedFeeCollection> root = mock(Root.class, Answers.RETURNS_DEEP_STUBS);
        CriteriaQuery<CombinedFeeCollection> query = mock(CriteriaQuery.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class, Answers.RETURNS_DEEP_STUBS);

        Predicate mobilePredicate = CombinedFeeCollectionSpecifications
                .getSearchSpecification(null, null, null, null, "mobileNo", "9712656658")
                .toPredicate(root, query, cb);

        assertNotNull(mobilePredicate);
        verify(root, times(1)).get("mobileNo");
        verify(root, times(1)).get("secondaryMobile");

        reset(root);
        Predicate defaultPredicate = CombinedFeeCollectionSpecifications
                .getSearchSpecification(null, null, null, null, null, "98765 43210")
                .toPredicate(root, query, cb);

        assertNotNull(defaultPredicate);
        verify(root, times(1)).get("mobileNo");
        verify(root, times(1)).get("secondaryMobile");
        verify(cb, times(2)).like(any(), eq("%9876543210%"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void admissionSpecification_SearchesDigitsInSecondaryMobileInAllMode() {
        Root<Admission> root = mock(Root.class, Answers.RETURNS_DEEP_STUBS);
        CriteriaQuery<Admission> query = mock(CriteriaQuery.class);
        CriteriaBuilder cb = mock(CriteriaBuilder.class, Answers.RETURNS_DEEP_STUBS);

        AdmissionSearchDTO dto = AdmissionSearchDTO.builder()
                .searchField("ALL")
                .searchTerm("97126 56658")
                .build();

        assertNotNull(AdmissionSpecifications.getSearchSpecification(dto).toPredicate(root, query, cb));
        verify(root, times(2)).get("mobilePrimary");
        verify(root, times(2)).get("mobileSecondary");
    }
}
