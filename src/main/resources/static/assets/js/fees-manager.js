// fees-manager.js

function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

let feesData = [];
let allCourses = [];
let filteredCourses = [];
let currentPage = 1;
let entriesPerPage = 25;
let filteredData = [];
let totalPages = 0;
let totalElements = 0;
let feesFilters = {
    searchTerm: '',
    searchField: 'ALL',
    status: '',
    course: '',
    fromDate: '',
    toDate: '',
    createdDateFrom: '',
    createdDateTo: '',
    dashFilter: '',
    dueDateFilters: []
};
let dueDateOptionsCache = [];
let pendingDueDateDraft = new Set();
let currentStudentId = null;
let importedFeesData = [];
// CSRF Token Configuration
let csrfToken = null;
let csrfHeader = null;

// Get CSRF token from meta tags
function getCsrfToken() {
    if (!csrfToken) {
        csrfToken = document.querySelector('meta[name="_csrf"]')?.getAttribute('content');
        csrfHeader = document.querySelector('meta[name="_csrf_header"]')?.getAttribute('content');
    }
    return { token: csrfToken, header: csrfHeader };
}

// Get CSRF headers object for fetch requests
function getCsrfHeaders() {
    const csrf = getCsrfToken();
    const headers = {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
    };

    if (csrf.token && csrf.header) {
        headers[csrf.header] = csrf.token;
    }

    return headers;
}

let banks = [];
let paymentModes = [];

const API_BASE = '/api/fees-manager';

function showLoading(message) {
    Swal.fire({
        title: message,
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading()
    });
}

function showSuccess(message) {
    Swal.fire({
        icon: 'success',
        title: 'Success!',
        text: message,
        confirmButtonColor: '#667eea',
        timer: 2000
    });
}

function showError(message) {
    Swal.fire({
        icon: 'error',
        title: 'Error!',
        text: message,
        confirmButtonColor: '#ef4444'
    });
}

// Load banks from API
async function loadBanks() {
    try {
        let response = await fetch('/bank/active', {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            response = await fetch('/bank/list?page=0&size=1000', {
                headers: getCsrfHeaders()
            });
        }

        if (response.ok) {
            const result = await response.json();

            // Handle different response formats
            if (result.success && result.data) {
                banks = result.data;
            } else if (result.content && Array.isArray(result.content)) {
                banks = result.content;
            } else if (Array.isArray(result)) {
                banks = result;
            } else {
                banks = [];
            }

            populateBankDropdowns();
        }
    } catch (error) {
        console.error('Error loading banks:', error);
        populateBankDropdowns();
    }
}

// Load payment modes from API
async function loadPaymentModes() {
    try {
        const response = await fetch('/api/payment-modes/active', {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            const result = await response.json();

            paymentModes = Array.isArray(result) ? result : [];
            populatePaymentModeDropdowns();
        }
    } catch (error) {
        console.error('Error loading payment modes:', error);
        populatePaymentModeDropdowns();
    }
}

// Populate bank dropdowns
function populateBankDropdowns() {
    const bankSelects = ['bankName', 'refundBankName'];

    bankSelects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (select) {
            const currentVal = select.value;
            const bankSet = new Set();

            // Existing options from HTML
            Array.from(select.options).forEach(opt => {
                if (opt.value && opt.value.trim() !== '') {
                    bankSet.add(opt.value.trim());
                }
            });

            // Master data from API
            if (Array.isArray(banks)) {
                banks.forEach(b => {
                    const name = typeof b === 'string' ? b : (b.bankName || b.name);
                    if (name && name.trim() !== '') bankSet.add(name.trim());
                });
            }

            // Sort ASC (A, B, C, D...)
            const sortedBanks = Array.from(bankSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

            select.innerHTML = '<option value="">-- Select Bank --</option>';
            sortedBanks.forEach(b => {
                const option = document.createElement('option');
                option.value = b;
                option.textContent = b;
                select.appendChild(option);
            });

            if (currentVal) select.value = currentVal;
        }
    });
}

// Populate payment mode dropdowns
function populatePaymentModeDropdowns() {
    const paymentModeSelects = ['onlinePaymentMode', 'refundOnlinePaymentMode'];

    paymentModeSelects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (select) {
            const currentValue = select.value;
            const modeSet = new Set();

            // Existing options from HTML
            Array.from(select.options).forEach(opt => {
                if (opt.value && opt.value.trim() !== '') {
                    modeSet.add(opt.value.trim());
                }
            });

            // Master data from API
            if (Array.isArray(paymentModes)) {
                paymentModes.forEach(m => {
                    if (m && m.isActive !== false) {
                        const title = typeof m === 'string' ? m : (m.paymentModeTitle || m.name || m.title);
                        if (title && title.trim() !== '') modeSet.add(title.trim());
                    }
                });
            }

            // Sort ASC (A, B, C, D...)
            const sortedModes = Array.from(modeSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

            select.innerHTML = '<option value="">-- Select Mode --</option>';
            sortedModes.forEach(m => {
                const option = document.createElement('option');
                option.value = m;
                option.textContent = m;
                select.appendChild(option);
            });

            // Restore previous selection if it exists
            if (currentValue) {
                select.value = currentValue;
            }
        }
    });
}

document.addEventListener('DOMContentLoaded', async function () {
    initializeEventListeners();
    initFilterToggle();      // initialize advanced collapsible filters toggle
    initDueDateColumnFilter();
    setDefaultDates();

    // ── Dashboard reminder card deep-link: read ?dashFilter= param ──
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('dashFilter')) {
        applyDashboardFilterFromURL();
    } else {
        loadFeesFromBackend();
        updateFilterBadge();     // update initial filters badge state
    }

    loadDueDateFilterOptions();
    await loadCoursesForFilter();
    initCourseTypeahead();   // initialize custom typeahead dropdown chips
});

/**
 * Reads the ?dashFilter= URL query param set by dashboard reminder cards
 * and pre-applies the matching filter combination on the Fees Manager.
 */
function applyDashboardFilterFromURL() {
    const urlParams = new URLSearchParams(window.location.search);
    const dashFilter = urlParams.get('dashFilter');
    if (!dashFilter) return;

    feesFilters.dashFilter = dashFilter;

    const statusFilter   = document.getElementById('statusFilter');
    const fromDateFilter = document.getElementById('fromDateFilter');
    const toDateFilter   = document.getElementById('toDateFilter');

    // Reset date fields so they do not conflict with the dashFilter query
    if (fromDateFilter) fromDateFilter.value = '';
    if (toDateFilter)   toDateFilter.value   = '';

    switch (dashFilter) {
        case 'pending':
            if (statusFilter) statusFilter.value = 'Pending';
            break;

        case 'overdue':
            if (statusFilter) statusFilter.value = 'Overdue';
            break;

        case 'upcoming5days':
            if (statusFilter) statusFilter.value = 'Pending';
            break;

        case 'last6months':
            if (statusFilter) statusFilter.value = 'Pending';
            break;

        default:
            break;
    }

    // Open the advanced filters panel so user can see which filters are active
    const panel = document.getElementById('advancedFiltersPanel');
    if (panel && !panel.classList.contains('show')) {
        try {
            new bootstrap.Collapse(panel, { toggle: false }).show();
        } catch(e) { /* bootstrap may not be ready yet */ }
    }

    // Apply the filters and update badge
    updateFilterBadge();
    applyFilters();

    console.log('[DASH-FILTER] Applied dashboard filter:', dashFilter);
}

function debugAPICall(endpoint, method = 'GET') {
}

function initializeEventListeners() {

    loadBanks();
    loadPaymentModes();

    // Search
    document.getElementById('searchInput').addEventListener('input', debounce(applyFilters, 500));
    document.getElementById('searchFieldSelect')?.addEventListener('change', applyFilters);

    // Entries per page — preserve active filters when changing page size
    document.getElementById('entriesPerPage').addEventListener('change', function () {
        entriesPerPage = parseInt(this.value);
        currentPage = 1;
        // Re-run applyFilters so active dashboard filters are preserved
        applyFilters();
    });

    // Import Type Selection
    document.querySelectorAll('input[name="feesImportType"]').forEach(radio => {
        radio.addEventListener('change', handleFeesImportTypeChange);
    });

    // Import/Export
    document.getElementById('btnImportCSV').addEventListener('click', () => {
        new bootstrap.Modal(document.getElementById('importModal')).show();
    });



    // Export dropdown toggle initialization
    initExportDropdown();

    // Import Button
    document.getElementById('importBtn').addEventListener('click', importFeesCSV);

    // Browse File Button
    document.getElementById('btnBrowseFile')?.addEventListener('click', () => {
        document.getElementById('csvFileInput').click();
    });

    // File Input Change
    document.getElementById('csvFileInput')?.addEventListener('change', function (e) {
        handleFeesCSVFile(e.target.files[0]);
    });

    // Drag and drop
    const importArea = document.getElementById('importArea');
    if (importArea) {
        importArea.addEventListener('dragover', handleDragOver);
        importArea.addEventListener('dragleave', handleDragLeave);
        importArea.addEventListener('drop', handleDrop);
    }

    // Fee Receipt Modal
    document.getElementById('enableGst').addEventListener('change', toggleGstFields);
    document.getElementById('paymentMode').addEventListener('change', togglePaymentFields);
    document.getElementById('btnSaveReceipt').addEventListener('click', saveReceipt);

    // Change Status Modal
    document.getElementById('btnSaveStatus').addEventListener('click', saveStatus);

    // Installments Modal
    document.getElementById('btnGenerateInstallments').addEventListener('click', generateInstallments);
    document.getElementById('btnSaveInstallments').addEventListener('click', saveInstallments);

    // Refund Modal
    document.getElementById('refundPaymentMode').addEventListener('change', toggleRefundPaymentFields);
    document.getElementById('btnSaveRefund').addEventListener('click', saveRefund);
    document.getElementById('btnSaveRefundPrint').addEventListener('click', saveAndPrintRefund);

    // Status and Course filters
    document.getElementById('courseFilter')?.addEventListener('change', () => { applyFilters(); updateFilterBadge(); });
    document.getElementById('statusFilter')?.addEventListener('change', () => { applyFilters(); updateFilterBadge(); });
    document.getElementById('fromDateFilter')?.addEventListener('change', () => { applyFilters(); updateFilterBadge(); });
    document.getElementById('toDateFilter')?.addEventListener('change', () => { applyFilters(); updateFilterBadge(); });
    document.getElementById('btnClearFilters')?.addEventListener('click', () => { clearFilters(); updateFilterBadge(); });
}

// ==================== FILTERS ====================

async function loadCoursesForFilter() {
    try {
        const response = await fetch('/api/courses/dropdown', {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            allCourses = await response.json();
            filteredCourses = [...allCourses];
            populateCourseFilter();
        }
    } catch (error) {
        console.error('Error loading courses:', error);
    }
}

/* ── Course Typeahead Chip Widget ── */
let selectedCourseChips = [];   // course names currently selected

function populateCourseFilter() {
    const select = document.getElementById('courseFilter');
    if (!select) return;
    select.innerHTML = '<option value=""></option>';
    (allCourses || []).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.courseName;
        opt.textContent = c.courseName;
        select.appendChild(opt);
    });
}

function syncCourseFilterSelect() {
    const select = document.getElementById('courseFilter');
    if (!select) return;
    const val = selectedCourseChips[0] || '';
    select.value = val;
    // fire change to trigger applyFilters
    select.dispatchEvent(new Event('change', { bubbles: true }));
}

function renderCourseChips() {
    const wrap = document.getElementById('courseChipsWrap');
    const input = document.getElementById('courseSearchInput');
    if (!wrap || !input) return;
    wrap.querySelectorAll('.course-chip').forEach(el => el.remove());
    selectedCourseChips.forEach(name => {
        const chip = document.createElement('span');
        chip.className = 'course-chip';
        chip.innerHTML = `<span class="course-chip-name" title="${name}">${name}</span>
            <button type="button" class="course-chip-close" aria-label="Remove ${name}" data-course="${name}">
                <i class="bi bi-x"></i>
            </button>`;
        chip.querySelector('.course-chip-close').addEventListener('click', (e) => {
            e.stopPropagation();
            selectedCourseChips = selectedCourseChips.filter(n => n !== name);
            renderCourseChips();
            syncCourseFilterSelect();
            updateFilterBadge();
        });
        wrap.insertBefore(chip, input);
    });
}

function buildCourseDropdown(term) {
    const dd = document.getElementById('courseDropdown');
    if (!dd) return;
    const filtered = (allCourses || []).filter(c =>
        String(c.courseName || '').toLowerCase().includes((term || '').toLowerCase().trim())
    );
    dd.innerHTML = '';
    if (filtered.length === 0) {
        dd.innerHTML = '<li class="dd-empty">No courses found</li>';
    } else {
        filtered.forEach(c => {
            const isSelected = selectedCourseChips.includes(c.courseName);
            const li = document.createElement('li');
            li.setAttribute('role', 'option');
            li.setAttribute('data-course', c.courseName);
            if (isSelected) li.classList.add('already-selected');
            li.innerHTML = `<i class="bi bi-mortarboard" style="font-size:0.78rem;color:#94a3b8;"></i>
                <span>${c.courseName}</span>
                ${isSelected ? '<i class="bi bi-check2 course-dd-check"></i>' : ''}`;
            li.addEventListener('mousedown', (e) => {
                e.preventDefault();
                if (!isSelected) {
                    selectedCourseChips = [c.courseName];
                    renderCourseChips();
                    syncCourseFilterSelect();
                    closeCourseDropdown();
                    document.getElementById('courseSearchInput').value = '';
                }
            });
            dd.appendChild(li);
        });
    }
}

function openCourseDropdown(term) {
    buildCourseDropdown(term);
    document.getElementById('courseDropdown')?.classList.add('open');
}
function closeCourseDropdown() {
    document.getElementById('courseDropdown')?.classList.remove('open');
}

function filterCourseList() {
    const term = document.getElementById('courseSearchInput')?.value || '';
    openCourseDropdown(term);
}

function initCourseTypeahead() {
    const input  = document.getElementById('courseSearchInput');
    const dd     = document.getElementById('courseDropdown');
    const widget = document.getElementById('courseChipsInput');
    if (!input || !dd) return;

    widget?.addEventListener('click', () => input.focus());
    input.addEventListener('focus', () => openCourseDropdown(input.value));
    input.addEventListener('input', () => openCourseDropdown(input.value));

    input.addEventListener('keydown', (e) => {
        const items = [...dd.querySelectorAll('li:not(.already-selected):not(.dd-empty)')];
        const highlighted = dd.querySelector('li.highlighted');
        let idx = items.indexOf(highlighted);

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (highlighted) highlighted.classList.remove('highlighted');
            idx = (idx + 1) % items.length;
            items[idx]?.classList.add('highlighted');
            items[idx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (highlighted) highlighted.classList.remove('highlighted');
            idx = (idx - 1 + items.length) % items.length;
            items[idx]?.classList.add('highlighted');
            items[idx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (highlighted) highlighted.dispatchEvent(new MouseEvent('mousedown'));
        } else if (e.key === 'Escape') {
            closeCourseDropdown();
            input.blur();
        } else if (e.key === 'Backspace' && input.value === '' && selectedCourseChips.length) {
            selectedCourseChips.pop();
            renderCourseChips();
            syncCourseFilterSelect();
            updateFilterBadge();
        }
    });

    document.addEventListener('mousedown', (e) => {
        if (!document.getElementById('courseTypeahead')?.contains(e.target)) {
            closeCourseDropdown();
        }
    });
}

// ── Filter Badge Counter ──
function updateFilterBadge() {
    let count = 0;
    if (document.getElementById('courseFilter')?.value) count++;
    if (document.getElementById('statusFilter')?.value) count++;
    if (document.getElementById('fromDateFilter')?.value) count++;
    if (document.getElementById('toDateFilter')?.value) count++;
    if (Array.isArray(feesFilters.dueDateFilters) && feesFilters.dueDateFilters.length > 0) count++;

    const badge = document.getElementById('filterBadge');
    const btn   = document.getElementById('btnToggleFilters');
    if (badge) {
        badge.textContent = count;
        badge.classList.toggle('d-none', count === 0);
    }
    if (btn) {
        btn.classList.toggle('btn-outline-secondary', count === 0);
        btn.classList.toggle('btn-primary',           count > 0);
    }
}

// ── Filter Panel Toggle (Double-Click Animation Protected) ──
function initFilterToggle() {
    const btn    = document.getElementById('btnToggleFilters');
    const panel  = document.getElementById('advancedFiltersPanel');
    if (!btn || !panel) return;

    let isAnimating = false;
    const bsCollapse = new bootstrap.Collapse(panel, { toggle: false });

    panel.addEventListener('shown.bs.collapse',  () => { isAnimating = false; btn.setAttribute('aria-expanded','true');  btn.classList.add('filter-btn-open'); });
    panel.addEventListener('hidden.bs.collapse', () => { isAnimating = false; btn.setAttribute('aria-expanded','false'); btn.classList.remove('filter-btn-open'); });
    panel.addEventListener('show.bs.collapse',   () => { isAnimating = true; });
    panel.addEventListener('hide.bs.collapse',   () => { isAnimating = true; });

    btn.addEventListener('click', () => {
        if (isAnimating) return;
        bsCollapse.toggle();
    });
}

function applyFilters() {
    const newStatus = document.getElementById('statusFilter')?.value || '';

    // If user changed status manually away from the dashboard filter, clear dashFilter
    if (feesFilters.dashFilter) {
        if (feesFilters.dashFilter === 'overdue' && newStatus && newStatus.toLowerCase() !== 'overdue') {
            feesFilters.dashFilter = '';
        } else if ((feesFilters.dashFilter === 'pending' || feesFilters.dashFilter === 'upcoming5days' || feesFilters.dashFilter === 'last6months') 
                && newStatus && newStatus.toLowerCase() !== 'pending') {
            feesFilters.dashFilter = '';
        }
    }

    feesFilters.status = newStatus;
    feesFilters.course = document.getElementById('courseFilter')?.value || '';
    feesFilters.searchTerm = document.getElementById('searchInput')?.value || '';
    feesFilters.searchField = document.getElementById('searchFieldSelect')?.value || 'ALL';
    feesFilters.fromDate = document.getElementById('fromDateFilter')?.value || '';
    feesFilters.toDate = document.getElementById('toDateFilter')?.value || '';

    currentPage = 1;
    loadFeesFromBackend();
}

function clearFilters() {
    const statusFilter = document.getElementById('statusFilter');
    const courseFilter = document.getElementById('courseFilter');
    const searchInput = document.getElementById('searchInput');
    const searchFieldSelect = document.getElementById('searchFieldSelect');
    const courseSearchInput = document.getElementById('courseSearchInput');
    const fromDateFilter = document.getElementById('fromDateFilter');
    const toDateFilter = document.getElementById('toDateFilter');

    if (statusFilter) statusFilter.value = '';
    if (courseFilter) courseFilter.value = '';
    if (searchInput) searchInput.value = '';
    if (searchFieldSelect) searchFieldSelect.value = 'ALL';
    if (courseSearchInput) courseSearchInput.value = '';
    if (fromDateFilter) fromDateFilter.value = '';
    if (toDateFilter) toDateFilter.value = '';

    // Reset typeahead chips
    selectedCourseChips = [];
    renderCourseChips();
    closeCourseDropdown();

    feesFilters = {
        searchTerm: '',
        searchField: 'ALL',
        status: '',
        course: '',
        fromDate: '',
        toDate: '',
        createdDateFrom: '',
        createdDateTo: '',
        dashFilter: '',
        dueDateFilters: []
    };
    updateDueDateFilterHeaderUI();

    // Clean up query param from browser address bar without reload
    if (window.history.replaceState) {
        const cleanUrl = window.location.protocol + "//" + window.location.host + window.location.pathname;
        window.history.replaceState({ path: cleanUrl }, '', cleanUrl);
    }

    filteredCourses = [...allCourses];
    populateCourseFilter();

    currentPage = 1;
    loadFeesFromBackend();
}

// ==================== IMPORT FUNCTIONS ====================

function handleFeesImportTypeChange() {
    const oldFormatInfo = document.getElementById('oldFeesFormatInfo');
    const newFormatInfo = document.getElementById('newFeesFormatInfo');
    const isOld = this.value === 'old';

    oldFormatInfo.style.display = isOld ? 'block' : 'none';
    newFormatInfo.style.display = isOld ? 'none' : 'block';

    resetFeesImport();
}

function resetFeesImport() {
    document.getElementById('importPreview').style.display = 'none';
    document.getElementById('csvFileInput').value = '';
    document.getElementById('importBtn').disabled = true;
    importedFeesData = [];
}

function handleFeesCSVFile(file) {
    if (!file) return;

    if (!file.name.endsWith('.csv')) {
        Swal.fire({
            icon: 'error',
            title: 'Invalid File',
            text: 'Please upload a valid CSV file',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => parseFeesCSV(e.target.result);
    reader.onerror = () => {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Failed to read file',
            confirmButtonColor: '#667eea'
        });
    };
    reader.readAsText(file);
}

function parseFeesCSV(text) {
    const lines = text.split('\n').filter(line => line.trim());

    importedFeesData = [];
    const previewData = [];

    // Skip header row
    for (let i = 1; i < lines.length; i++) {
        const values = lines[i].match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
        const row = values.map(v => v.trim().replace(/^"|"$/g, ''));

        if (row.length > 0) {
            const record = {
                registrationNumber: row[0] || '',
                studentName: row[1] || '',
                mobile: row[2] || '',
                totalFees: parseFloat(row[3]) || 0,
                feesDue: parseFloat(row[4]) || 0,
                totalPaid: parseFloat(row[5]) || 0,
                dueDate: row[6] || null,
                feesRefund: parseFloat(row[7]) || 0,
                status: row[8] || 'Pending',
                course: row[9] || ''
            };

            // Validate required fields
            if (record.registrationNumber || record.mobile) {
                importedFeesData.push(record);
                if (previewData.length < 5) previewData.push(record);
            } else {
                console.warn(`Row ${i}: Missing required fields, skipping`);
            }
        }
    }

    displayFeesPreview(previewData);
    document.getElementById('recordCount').textContent = importedFeesData.length;
    document.getElementById('importBtn').disabled = importedFeesData.length === 0;
}

function displayFeesPreview(data) {
    const thead = document.getElementById('previewTableHead');
    const tbody = document.getElementById('previewTableBody');

    thead.innerHTML = '<tr><th>Reg No.</th><th>Student Name</th><th>Mobile</th><th>Total Fees</th><th>Status</th></tr>';
    tbody.innerHTML = data.map(row => `
        <tr>
            <td>${row.registrationNumber || '-'}</td>
            <td>${row.studentName || '-'}</td>
            <td>${row.mobile || '-'}</td>
            <td>₹${row.totalFees?.toLocaleString() || '0'}</td>
            <td><span class="badge ${row.status === 'Clear' ? 'bg-success' : 'bg-warning'}">${row.status || 'Pending'}</span></td>
        </tr>
    `).join('');

    document.getElementById('importPreview').style.display = 'block';
}

async function importFeesCSV() {
    if (importedFeesData.length === 0) {
        Swal.fire({
            icon: 'error',
            title: 'No Data',
            text: 'No valid data to import',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    try {
        Swal.fire({
            title: 'Importing...',
            text: `Processing ${importedFeesData.length} records`,
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading()
        });

        // Send to backend
        const response = await fetch('/api/fees-manager/bulk-import-json', {
            method: 'POST',
            headers: getCsrfHeaders(),
            body: JSON.stringify(importedFeesData)
        });

        const result = await response.json();

        Swal.close();
        bootstrap.Modal.getInstance(document.getElementById('importModal')).hide();

        if (result.success) {
            Swal.fire({
                icon: 'success',
                title: 'Import Complete!',
                html: `
                    <div class="text-start">
                        <p><strong>Total Records:</strong> ${result.totalRecords}</p>
                        <p><strong>Successfully Imported:</strong> ${result.successfulImports}</p>
                        <p><strong>Failed:</strong> ${result.failedImports}</p>
                    </div>
                `,
                confirmButtonColor: '#667eea'
            }).then(() => {
                // Reload the fees table
                loadFeesFromBackend();
                resetFeesImport();
            });
        } else {
            Swal.fire({
                icon: 'warning',
                title: 'Import Completed with Errors',
                html: `
                    <div class="text-start">
                        <p><strong>Total Records:</strong> ${result.totalRecords}</p>
                        <p><strong>Successfully Imported:</strong> ${result.successfulImports}</p>
                        <p><strong>Failed:</strong> ${result.failedImports}</p>
                        ${result.errors && result.errors.length > 0 ?
                        `<p class="mt-2"><strong>Errors:</strong></p>
                             <ul class="small">${result.errors.slice(0, 5).map(e =>
                            `<li>Row ${e.rowNumber}: ${e.errorMessage}</li>`
                        ).join('')}</ul>` : ''
                    }
                    </div>
                `,
                confirmButtonColor: '#667eea'
            }).then(() => {
                loadFeesFromBackend();
                resetFeesImport();
            });
        }

    } catch (error) {
        Swal.close();
        console.error('Import error:', error);
        Swal.fire({
            icon: 'error',
            title: 'Import Failed',
            text: error.message || 'Failed to import data',
            confirmButtonColor: '#ef4444'
        });
    }
}

function appendFeesFilterParams(params) {
    if (feesFilters.searchTerm && feesFilters.searchTerm.trim() !== '') {
        params.set('searchTerm', feesFilters.searchTerm.trim());
    }
    if (feesFilters.searchField && feesFilters.searchField.trim() !== '') {
        params.set('searchField', feesFilters.searchField.trim());
    }
    if (feesFilters.status && feesFilters.status.trim() !== '' && feesFilters.status.trim().toLowerCase() !== 'all') {
        if (feesFilters.status.trim().toLowerCase() === 'overdue') {
            params.set('overdue', 'true');
        } else {
            params.set('status', feesFilters.status.trim());
        }
    }
    if (feesFilters.course && feesFilters.course.trim() !== '') {
        params.set('course', feesFilters.course.trim());
    }
    if (feesFilters.fromDate && feesFilters.fromDate.trim() !== '') {
        params.set('dueDateFrom', feesFilters.fromDate.trim());
    }
    if (feesFilters.toDate && feesFilters.toDate.trim() !== '') {
        params.set('dueDateTo', feesFilters.toDate.trim());
    }
    if (feesFilters.dashFilter && feesFilters.dashFilter.trim() !== '') {
        params.set('dashFilter', feesFilters.dashFilter.trim());
    }
    if (feesFilters.createdDateFrom) {
        params.set('createdDateFrom', feesFilters.createdDateFrom);
    }
    if (feesFilters.createdDateTo) {
        params.set('createdDateTo', feesFilters.createdDateTo);
    }
    if (Array.isArray(feesFilters.dueDateFilters) && feesFilters.dueDateFilters.length > 0) {
        feesFilters.dueDateFilters.forEach(val => params.append('dueDateFilters', val));
    }
}

async function loadDueDateFilterOptions() {
    try {
        const response = await fetch(`${API_BASE}/due-date-options`, {
            headers: getCsrfHeaders()
        });
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        const options = await response.json();
        if (Array.isArray(options)) {
            dueDateOptionsCache = options;
        }
    } catch (error) {
        console.error('Error loading due date filter options:', error);
    }
}

function initDueDateColumnFilter() {
    document.getElementById('btnDueDateColumnFilter')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openDueDateFilterModal();
    });
    document.getElementById('btnDueDateMobileFilter')?.addEventListener('click', () => {
        openDueDateFilterModal();
    });

    document.getElementById('dueDateOptionSearch')?.addEventListener('input', (e) => {
        renderDueDateFilterOptions(e.target.value);
    });

    document.getElementById('dueDateSelectAll')?.addEventListener('change', (e) => {
        const checkAll = e.target.checked;
        const visibleBoxes = document.querySelectorAll('#dueDateOptionsList .due-date-option-checkbox');
        visibleBoxes.forEach(cb => {
            cb.checked = checkAll;
            if (checkAll) {
                pendingDueDateDraft.add(cb.value);
            } else {
                pendingDueDateDraft.delete(cb.value);
            }
        });
        syncDueDateSelectAllState();
    });

    document.getElementById('btnApplyDueDateFilter')?.addEventListener('click', () => {
        if (pendingDueDateDraft.size === 0) {
            return;
        }
        if (dueDateOptionsCache.length > 0 && pendingDueDateDraft.size >= dueDateOptionsCache.length) {
            feesFilters.dueDateFilters = [];
        } else {
            feesFilters.dueDateFilters = Array.from(pendingDueDateDraft);
        }
        updateDueDateFilterHeaderUI();
        updateFilterBadge();
        bootstrap.Modal.getInstance(document.getElementById('dueDateFilterModal'))?.hide();
        applyFilters();
    });

    document.getElementById('btnClearDueDateFilter')?.addEventListener('click', () => {
        feesFilters.dueDateFilters = [];
        updateDueDateFilterHeaderUI();
        updateFilterBadge();
        bootstrap.Modal.getInstance(document.getElementById('dueDateFilterModal'))?.hide();
        applyFilters();
    });

    updateDueDateFilterHeaderUI();
}

async function openDueDateFilterModal() {
    const modalEl = document.getElementById('dueDateFilterModal');
    if (!modalEl) return;

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();

    if (dueDateOptionsCache.length === 0) {
        await loadDueDateFilterOptions();
    }

    const active = feesFilters.dueDateFilters || [];
    if (active.length === 0) {
        pendingDueDateDraft = new Set(dueDateOptionsCache.map(opt => String(opt.value)));
    } else {
        pendingDueDateDraft = new Set(active.map(String));
    }

    const searchInput = document.getElementById('dueDateOptionSearch');
    if (searchInput) searchInput.value = '';
    renderDueDateFilterOptions('');
}

function escapeDueDateHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderDueDateFilterOptions(searchTerm) {
    const listEl = document.getElementById('dueDateOptionsList');
    if (!listEl) return;

    if (!dueDateOptionsCache || dueDateOptionsCache.length === 0) {
        listEl.innerHTML = '<div class="text-center py-3 text-muted small">No due date options available.</div>';
        syncDueDateSelectAllState();
        return;
    }

    const query = (searchTerm || '').trim().toLowerCase();
    const filtered = dueDateOptionsCache.filter(opt => {
        if (!query) return true;
        return String(opt.label || '').toLowerCase().includes(query)
            || String(opt.value || '').toLowerCase().includes(query);
    });

    if (filtered.length === 0) {
        listEl.innerHTML = '<div class="text-center py-3 text-muted small">No matching due date options.</div>';
        syncDueDateSelectAllState();
        return;
    }

    let html = '';
    let renderedDivider = false;
    filtered.forEach((opt, idx) => {
        if (opt.type === 'SPECIAL' && !renderedDivider && idx > 0) {
            html += '<div class="due-date-options-divider"></div>';
            renderedDivider = true;
        }
        const val = String(opt.value);
        const id = `dueDateOpt_${idx}_${val.replace(/[^a-zA-Z0-9_-]/g, 'dash')}`;
        const checked = pendingDueDateDraft.has(val) ? 'checked' : '';
        const countDisplay = opt.count != null ? Number(opt.count).toLocaleString() : '0';
        html += `
            <label class="due-date-option-item" for="${id}">
                <div class="form-check">
                    <input class="form-check-input due-date-option-checkbox"
                           type="checkbox"
                           id="${id}"
                           value="${escapeDueDateHtml(val)}"
                           ${checked}>
                    <span class="form-check-label">${escapeDueDateHtml(opt.label)}</span>
                </div>
                <span class="due-date-option-count">${countDisplay}</span>
            </label>
        `;
    });

    listEl.innerHTML = html;

    listEl.querySelectorAll('.due-date-option-checkbox').forEach(cb => {
        cb.addEventListener('change', () => {
            if (cb.checked) {
                pendingDueDateDraft.add(cb.value);
            } else {
                pendingDueDateDraft.delete(cb.value);
            }
            syncDueDateSelectAllState();
        });
    });

    syncDueDateSelectAllState();
}

function syncDueDateSelectAllState() {
    const selectAllEl = document.getElementById('dueDateSelectAll');
    const summaryEl = document.getElementById('dueDateSelectedSummary');
    const emptyWarnEl = document.getElementById('dueDateEmptyWarning');
    const applyBtn = document.getElementById('btnApplyDueDateFilter');

    const totalCount = dueDateOptionsCache.length;
    const selectedCount = pendingDueDateDraft.size;

    const visibleBoxes = [...document.querySelectorAll('#dueDateOptionsList .due-date-option-checkbox')];
    const visibleChecked = visibleBoxes.filter(cb => cb.checked).length;

    if (selectAllEl) {
        if (visibleBoxes.length === 0) {
            selectAllEl.checked = false;
            selectAllEl.indeterminate = false;
        } else if (visibleChecked === visibleBoxes.length) {
            selectAllEl.checked = true;
            selectAllEl.indeterminate = false;
        } else if (visibleChecked > 0) {
            selectAllEl.checked = false;
            selectAllEl.indeterminate = true;
        } else {
            selectAllEl.checked = false;
            selectAllEl.indeterminate = false;
        }
    }

    if (summaryEl) {
        summaryEl.textContent = selectedCount === totalCount && totalCount > 0
            ? `All (${totalCount})`
            : `${selectedCount} of ${totalCount} selected`;
    }

    const isNoneSelected = selectedCount === 0;
    emptyWarnEl?.classList.toggle('d-none', !isNoneSelected);
    if (applyBtn) {
        applyBtn.disabled = isNoneSelected;
    }
}

function updateDueDateFilterHeaderUI() {
    const count = Array.isArray(feesFilters.dueDateFilters) ? feesFilters.dueDateFilters.length : 0;
    const btn = document.getElementById('btnDueDateColumnFilter');
    const icon = document.getElementById('dueDateFilterIcon');
    const badge = document.getElementById('dueDateFilterCount');
    const mobileBadge = document.getElementById('dueDateMobileFilterCount');

    if (btn) {
        btn.classList.toggle('active', count > 0);
    }
    if (icon) {
        icon.classList.toggle('bi-funnel', count === 0);
        icon.classList.toggle('bi-funnel-fill', count > 0);
    }
    if (badge) {
        badge.textContent = count;
        badge.classList.toggle('d-none', count === 0);
    }
    if (mobileBadge) {
        mobileBadge.textContent = count;
        mobileBadge.classList.toggle('d-none', count === 0);
    }
}

async function loadFeesFromBackend() {
    try {
        const backendPage = Math.max(0, (currentPage || 1) - 1);
        const params = new URLSearchParams({
            page: String(backendPage),
            size: String(entriesPerPage),
            sortBy: 'createdAt',
            sortDirection: 'DESC'
        });

        appendFeesFilterParams(params);

        const response = await fetch(`/api/fees-manager?${params.toString()}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        totalPages = data.totalPages || 0;
        totalElements = data.totalElements || 0;
        currentPage = (data.number ?? 0) + 1;
        entriesPerPage = data.size || entriesPerPage;

        if (data.content && Array.isArray(data.content)) {
            feesData = data.content.map(item => ({
                admissionId: item.regNo,
                regNo: item.registrationNumber,
                studentName: item.studentName,
                mobile: item.mobile,
                totalFees: item.totalFees || 0,
                feesDue: item.feesDue || 0,
                totalPaid: item.totalPaid || 0,
                dueDate: item.dueDate,
                nextDueDate: item.nextDueDate, // map next due date too
                feesRefund: item.feesRefund || 0,
                status: item.status || 'Pending',
                course: item.course || 'N/A'
            }));
            filteredData = [...feesData];
            renderTable();
        } else {
            console.warn('No fees data available');
            feesData = [];
            filteredData = [];
            renderTable();

            // Show user-friendly error
            Swal.fire({
                icon: 'error',
                title: 'Failed to Load Data',
                text: 'Unable to load fees data. Please refresh the page.',
                confirmButtonColor: '#667eea'
            });
        }
    } catch (error) {
        console.error('Error loading fees:', error);
        feesData = [];
        filteredData = [];
        renderTable();

        // Show user-friendly error
        Swal.fire({
            icon: 'error',
            title: 'Failed to Load Data',
            text: 'Unable to load fees data. Please refresh the page.',
            confirmButtonColor: '#667eea'
        });
    }
}

// ==================== DRAG AND DROP ====================

function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.add('dragover');
}

function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove('dragover');
}

function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove('dragover');

    const file = e.dataTransfer.files[0];
    if (file && file.name.endsWith('.csv')) {
        handleFeesCSVFile(file);
    } else {
        Swal.fire({
            icon: 'error',
            title: 'Invalid File',
            text: 'Please upload a valid CSV file',
            confirmButtonColor: '#667eea'
        });
    }
}

// ==================== REMAINING FUNCTIONS (keep as-is) ====================

function setDefaultDates() {
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('receiptDate').value = today;
    document.getElementById('refundDate').value = today;
}

function handleSearch(e) {
    const searchTerm = e.target.value.toLowerCase();
    filteredData = feesData.filter(item =>
        item.regNo.toLowerCase().includes(searchTerm) ||
        item.studentName.toLowerCase().includes(searchTerm) ||
        item.mobile.includes(searchTerm) ||
        item.course.toLowerCase().includes(searchTerm)
    );
    currentPage = 1;
    renderTable();
}

async function changeFeesStatus(regNo) {
    if (!regNo) {
        showError('Registration number is missing');
        return;
    }

    currentStudentRegNo = regNo;

    //  Close any open modals first
    document.querySelectorAll('.modal.show').forEach(modal => {
        bootstrap.Modal.getInstance(modal)?.hide();
    });

    // Small delay to allow previous modal to close
    setTimeout(() => {
        //  Get current status
        const student = feesData.find(s => s.regNo === regNo);
        const currentStatus = student?.status || 'Pending';

        //  Set dropdown value
        const statusSelect = document.getElementById('paymentStatus');
        if (statusSelect) {
            statusSelect.value = currentStatus;
        }

        new bootstrap.Modal(document.getElementById('changeStatusModal')).show();
    }, 300);
}

// ── Current Logged-in User Helper ──
function getCurrentUser() {
    const fromInput = document.getElementById('currentUserName')?.value;
    if (fromInput && fromInput.trim() && fromInput.trim() !== 'null') return fromInput.trim();
    const fromNav = document.querySelector('.user-name')?.textContent?.trim();
    if (fromNav && fromNav !== 'null') return fromNav;
    return 'Admin';
}

// ── Format Display Date-Time Helper ──
function formatDisplayDateTime(dateTimeValue) {
    if (!dateTimeValue) return '-';
    try {
        let date;
        if (Array.isArray(dateTimeValue)) {
            const [year, month, day, hours = 0, minutes = 0, seconds = 0] = dateTimeValue;
            date = new Date(year, month - 1, day, hours, minutes, seconds);
        } else {
            const str = String(dateTimeValue).trim();
            if (str.includes(',')) {
                const parts = str.split(',').map(Number);
                if (parts.length >= 3 && parts.every(p => !isNaN(p))) {
                    const [year, month, day, hours = 0, minutes = 0, seconds = 0] = parts;
                    date = new Date(year, month - 1, day, hours, minutes, seconds);
                }
            }
            if (!date || isNaN(date.getTime())) {
                date = new Date(str);
            }
        }

        if (isNaN(date.getTime())) return String(dateTimeValue);

        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        const hours = String(date.getHours()).padStart(2, '0');
        const minutes = String(date.getMinutes()).padStart(2, '0');
        const seconds = String(date.getSeconds()).padStart(2, '0');
        return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
    } catch (e) {
        return String(dateTimeValue);
    }
}

async function openFeeInstallments(regNo) {
    if (!regNo) {
        showError('Registration number is missing');
        return;
    }

    currentStudentRegNo = regNo;
    const student = feesData.find(s => s.regNo === regNo);

    if (!student) {
        showError('Student record not found');
        return;
    }

    try {
        showLoading('Loading installments...');

        // Fetch admission details to retrieve admissionFeePaid, admissionReceiptNumber, etc.
        let admissionData = null;
        try {
            const admRes = await fetch(`/api/admissions/by-regno/${regNo}`, {
                credentials: 'include',
                headers: getCsrfHeaders()
            });
            if (admRes.ok) {
                admissionData = await admRes.json();
            }
        } catch (e) {
            console.warn('Could not fetch admission for regNo:', regNo, e);
        }

        const totalReceivable = admissionData
            ? (parseFloat(admissionData.totalReceivableFees) || student.totalFees || 0)
            : (student.totalFees || 0);
        const admFeePaid = admissionData ? (parseFloat(admissionData.admissionFeePaid) || 0) : 0;
        const targetInstAmount = (admissionData && admissionData.totalInstallmentAmount != null && admissionData.totalInstallmentAmount > 0)
            ? parseFloat(admissionData.totalInstallmentAmount)
            : Math.max(0, totalReceivable - admFeePaid);

        //  STEP 1: Fetch installment config from backend
        const configResponse = await fetch(`${API_BASE}/installment-config/${regNo}`, {
            headers: getCsrfHeaders()
        });

        let installmentConfig = {
            startDate: null,
            numberOfInstallments: null,
            daysBetween: null,
            totalAmount: targetInstAmount
        };

        if (configResponse.ok) {
            const config = await configResponse.json();
            if (config.hasExisting) {
                installmentConfig = {
                    startDate: config.startDate,
                    numberOfInstallments: config.numberOfInstallments,
                    daysBetween: config.daysBetween,
                    totalAmount: config.totalAmount || targetInstAmount
                };
            }
        }

        //  STEP 2: Fetch existing installments
        const response = await fetch(`${API_BASE}/installments/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) throw new Error('Failed to load installments');

        const installments = await response.json();
        Swal.close();

        // Populate form
        const nameEl = document.getElementById('feeInstStudentName');
        nameEl.textContent = student.studentName;
        nameEl.dataset.regNo = regNo;
        nameEl.dataset.admissionFeePaid = admFeePaid;
        nameEl.dataset.admissionCreatedBy = admissionData?.createdBy || '';
        nameEl.dataset.admissionCreatedAt = admissionData?.createdAt || '';

        document.getElementById('feeInstTotalAmount').value = totalReceivable.toFixed(2);
        document.getElementById('feeInstTotalInstAmount').value = targetInstAmount.toFixed(2);

        // Render Admission Fee Notice Banner
        const admNoticeEl = document.getElementById('feeInstAdmissionNotice');
        if (admNoticeEl) {
            if (admFeePaid > 0) {
                admNoticeEl.style.display = 'block';
                const admAmountEl = document.getElementById('feeInstAdmFeeAmount');
                const admDetailsEl = document.getElementById('feeInstAdmFeeDetails');
                const admBaseEl = document.getElementById('feeInstBaseAfterAdmFee');
                if (admAmountEl) admAmountEl.textContent = `₹${admFeePaid.toFixed(2)}`;
                if (admDetailsEl) {
                    const recNo = admissionData?.admissionReceiptNumber || 'Paid';
                    const recMode = admissionData?.admissionPaymentMode || 'Direct';
                    const recDate = admissionData?.admissionReceiptDate ? formatDate(admissionData.admissionReceiptDate) : '';
                    admDetailsEl.textContent = `${recNo}${recMode ? ' • ' + recMode : ''}${recDate ? ' • ' + recDate : ''}`;
                }
                if (admBaseEl) admBaseEl.textContent = `₹${targetInstAmount.toFixed(2)}`;
            } else {
                admNoticeEl.style.display = 'none';
            }
        }

        //  Pre-fill config fields
        if (installmentConfig.startDate) {
            document.getElementById('feeInstStartDate').value = installmentConfig.startDate;
        } else {
            document.getElementById('feeInstStartDate').value = new Date().toISOString().split('T')[0];
        }

        if (installmentConfig.numberOfInstallments) {
            document.getElementById('feeInstNoOfInstallments').value = installmentConfig.numberOfInstallments;
        }

        if (installmentConfig.daysBetween) {
            document.getElementById('feeInstDays').value = installmentConfig.daysBetween;
        }

        // Display installments table
        const tbody = document.getElementById('feeInstallmentsBody');
        const userRole = document.getElementById('currentUserRole')?.value;
        const isSuperAdmin = userRole && (userRole.toUpperCase().replace(/\s+|_/g, '') === 'SUPERADMIN');

        const auditSection = document.getElementById('feeInstAuditSection');
        if (auditSection) {
            auditSection.style.display = isSuperAdmin ? 'block' : 'none';
        }

        // Reset details
        if (document.getElementById('feeInstCreatedBy')) document.getElementById('feeInstCreatedBy').textContent = '-';
        if (document.getElementById('feeInstCreatedTime')) document.getElementById('feeInstCreatedTime').textContent = '-';
        if (document.getElementById('feeInstUpdatedBy')) document.getElementById('feeInstUpdatedBy').textContent = '-';
        if (document.getElementById('feeInstUpdatedTime')) document.getElementById('feeInstUpdatedTime').textContent = '-';

        if (installments.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No installments found. Click Generate to create installments.</td></tr>`;
        } else {
            tbody.innerHTML = installments.map(inst => {
                const statusBadge = inst.status === 'Refund'
                    ? '<span class="badge bg-danger">Refund</span>'
                    : `<span class="badge bg-${inst.status === 'Paid' ? 'success' : (inst.status === 'Partial' ? 'info' : 'warning')}">${inst.status}</span>`;

                const effectiveCreatedBy = (inst.createdBy && inst.createdBy !== 'SYSTEM' && inst.createdBy !== 'null')
                    ? inst.createdBy
                    : (admissionData?.createdBy || getCurrentUser());
                const createdTimeStr = inst.createdAt
                    ? formatDisplayDateTime(inst.createdAt)
                    : (admissionData?.createdAt ? formatDisplayDateTime(admissionData.createdAt) : formatDisplayDateTime(new Date()));
                const effectiveUpdatedBy = (inst.updatedBy && inst.updatedBy !== '-' && inst.updatedBy !== 'null') ? inst.updatedBy : '-';
                const updatedTimeStr = (inst.updatedAt && inst.updatedAt !== 'N/A' && inst.updatedAt !== 'null') ? formatDisplayDateTime(inst.updatedAt) : '-';

                const effectiveDate = inst.paidDate || inst.dueDate || '';
                const formattedDate = formatDate(effectiveDate);

                return `
                <tr data-installment-id="${inst.id}" 
                    data-created-by="${effectiveCreatedBy}" 
                    data-created-time="${createdTimeStr}"
                    data-updated-by="${effectiveUpdatedBy}" 
                    data-updated-time="${updatedTimeStr}"
                    style="cursor: pointer;">
                    <td data-label="DUE DATE">${formattedDate}</td>
                    <td data-label="AMOUNT">₹${parseFloat(inst.amount).toFixed(2)}</td>
                    <td data-label="STATUS">${statusBadge}</td>
                    <td data-label="NOTES" class="small text-muted">${inst.notes || '-'}</td>
                    <td data-label="ACTIONS">
                        <div class="d-flex align-items-center justify-content-end gap-2">
                            <button class="btn btn-sm btn-primary" onclick="editInstallment(${inst.id}, '${effectiveDate}', ${inst.amount}, '${inst.status}', '${(inst.notes || '').replace(/'/g, "\\'")}')" title="Edit">
                                <i class="bi bi-pencil"></i>
                            </button>
                            ${inst.status !== 'Refund' ? `
                            <button class="btn btn-sm btn-danger" onclick="deleteInstallment(${inst.id})" title="Delete">
                                <i class="bi bi-trash"></i>
                            </button>
                            ` : ''}
                        </div>
                    </td>
                </tr>
            `}).join('');

            // Highlight and populate logic
            if (isSuperAdmin) {
                const rows = tbody.querySelectorAll('tr');
                rows.forEach(row => {
                    row.addEventListener('click', function(e) {
                        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) {
                            return;
                        }
                        rows.forEach(r => r.classList.remove('table-active'));
                        this.classList.add('table-active');
                        
                        document.getElementById('feeInstCreatedBy').textContent = this.dataset.createdBy || getCurrentUser();
                        document.getElementById('feeInstCreatedTime').textContent = this.dataset.createdTime || formatDisplayDateTime(new Date());
                        document.getElementById('feeInstUpdatedBy').textContent = this.dataset.updatedBy || '-';
                        document.getElementById('feeInstUpdatedTime').textContent = this.dataset.updatedTime || '-';
                    });
                });

                // Auto click/select the first row
                if (rows.length > 0) {
                    const firstRow = rows[0];
                    firstRow.classList.add('table-active');
                    document.getElementById('feeInstCreatedBy').textContent = firstRow.dataset.createdBy || getCurrentUser();
                    document.getElementById('feeInstCreatedTime').textContent = firstRow.dataset.createdTime || formatDisplayDateTime(new Date());
                    document.getElementById('feeInstUpdatedBy').textContent = firstRow.dataset.updatedBy || '-';
                    document.getElementById('feeInstUpdatedTime').textContent = firstRow.dataset.updatedTime || '-';
                }
            }
        }

        const modalEl = document.getElementById('feeInstallmentsModal');
        const isShown = modalEl.classList.contains('show');
        if (!isShown) {
            bootstrap.Modal.getOrCreateInstance(modalEl).show();
        }

    } catch (error) {
        Swal.close();
        console.error('Error:', error);
        showError('Failed to load installments');
    }
}

// Delete installment function
window.deleteInstallment = async function (installmentId) {
    const result = await Swal.fire({
        title: 'Delete Installment?',
        text: 'This action cannot be undone',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Yes, Delete',
        cancelButtonText: 'Cancel',
        confirmButtonColor: '#ef4444'
    });

    if (result.isConfirmed) {
        try {
            showLoading('Deleting installment...');

            const response = await fetch(`/api/fees-manager/installments/${installmentId}`, {
                method: 'DELETE',
                headers: getCsrfHeaders()
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.message || 'Failed to delete installment');
            }

            Swal.close();
            showSuccess('Installment deleted successfully!');

            // Reload the current modal
            const feeInstModal = document.getElementById('feeInstallmentsModal');
            if (feeInstModal && bootstrap.Modal.getInstance(feeInstModal)) {
                // Get current regNo from the modal title
                const studentNameEl = document.getElementById('feeInstStudentName');
                if (studentNameEl) {
                    // Find the admission by student name
                    const student = feesData.find(s => s.studentName === studentNameEl.textContent);
                    if (student) {
                        // Reload installments
                        openFeeInstallments(student.regNo);
                    }
                }
            } else {
                // Fallback: reload page
                loadFeesFromBackend();
            }

        } catch (error) {
            Swal.close();
            console.error('Error:', error);
            showError(error.message || 'Failed to delete installment');
        }
    }
};

// Edit installment function
window.editInstallment = async function (id, dueDate, amount, status, notes) {
    // Close installments modal first to avoid z-index/backdrop focus locking issues
    const installmentsModalElement = document.getElementById('feeInstallmentsModal');
    const installmentsModalInstance = bootstrap.Modal.getOrCreateInstance(installmentsModalElement);
    if (installmentsModalInstance) {
        installmentsModalInstance.hide();
    }

    // Wait for the modal transition to complete and clean up leftover backdrops
    await new Promise(resolve => setTimeout(resolve, 150));
    document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';

    const { value: formValues } = await Swal.fire({
        title: 'Edit Installment',
        html: `
            <div class="text-start">
                <div class="mb-3">
                    <label class="form-label">Due Date</label>
                    <input type="date" class="form-control" id="editInstDueDate" value="${dueDate}">
                </div>
                <div class="mb-3">
                    <label class="form-label">Amount</label>
                    <input type="number" class="form-control" id="editInstAmount" value="${amount}" step="0.01">
                </div>
                <div class="mb-3">
                    <label class="form-label">Status</label>
                    <select class="form-select" id="editInstStatus">
                        <option value="Pending" ${status === 'Pending' ? 'selected' : ''}>Pending</option>
                        <option value="Paid" ${status === 'Paid' ? 'selected' : ''}>Paid</option>
                        <option value="Partial" ${status === 'Partial' ? 'selected' : ''}>Partial</option>
                        <option value="Overdue" ${status === 'Overdue' ? 'selected' : ''}>Overdue</option>
                        <option value="Refund" ${status === 'Refund' ? 'selected' : ''}>Refund</option>
                    </select>
                </div>
                <div class="mb-3">
                    <label class="form-label">Notes</label>
                    <textarea class="form-control" id="editInstNotes" rows="2">${notes || ''}</textarea>
                </div>
            </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: 'Update',
        confirmButtonColor: '#667eea',
        preConfirm: () => {
            return {
                dueDate: document.getElementById('editInstDueDate').value,
                amount: parseFloat(document.getElementById('editInstAmount').value),
                status: document.getElementById('editInstStatus').value,
                notes: document.getElementById('editInstNotes').value
            }
        }
    });

    if (formValues) {
        try {
            showLoading('Updating installment...');
            const response = await fetch(`/api/fees-manager/installments/${id}`, {
                method: 'PUT',
                headers: getCsrfHeaders(),
                body: JSON.stringify(formValues)
            });

            if (!response.ok) throw new Error('Failed to update installment');

            Swal.close();
            showSuccess('Installment updated and fees synced!');

            // Reload installments modal
            const studentNameEl = document.getElementById('feeInstStudentName');
            const student = feesData.find(s => s.studentName === studentNameEl.textContent);
            if (student) {
                openFeeInstallments(student.regNo);
            }
            
            // Also reload background table to reflect sync
            loadFeesFromBackend();

        } catch (error) {
            showError(error.message);
            // Re-open installments modal on failure
            if (installmentsModalInstance) {
                installmentsModalInstance.show();
            }
        }
    } else {
        // Re-open installments modal when canceled/dismissed
        if (installmentsModalInstance) {
            installmentsModalInstance.show();
        }
    }
};

async function loadRefundHistory(regNo) {
    try {
        const response = await fetch(`${API_BASE}/refunds/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            const refunds = await response.json();
            const tbody = document.getElementById('refundHistoryBody');

            if (refunds.length === 0) {
                tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">No refund records found</td></tr>';
            } else {
                tbody.innerHTML = refunds.map(ref => `
                    <tr>
                        <td data-label="REFUND NO."><strong>${ref.refundNumber}</strong></td>
                        <td data-label="DATE">${formatDate(ref.refundDate)}</td>
                        <td data-label="AMOUNT" class="text-danger"><strong>-₹${ref.refundAmount.toFixed(2)}</strong></td>
                        <td data-label="MODE"><span class="badge bg-info">${ref.paymentMode}</span></td>
                        <td data-label="NOTES" class="small">${ref.notes || '-'}</td>
                        <td data-label="ISSUED BY" class="small">${ref.issuedBy || ref.createdBy || 'SYSTEM'}</td>
                        <td data-label="STATUS"><span class="badge bg-danger">Refunded</span></td>
                    </tr>
                `).join('');
            }
        }

    } catch (error) {
        console.error('Error loading refund history:', error);
    }
}

function renderTable() {
    const tbody = document.querySelector('#feesTable tbody');

    if (!filteredData || filteredData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" class="text-center py-4">
                    <p class="mb-0 text-muted">No data available</p>
                </td>
            </tr>
        `;
        updatePagination();
        return;
    }

    // Backend already returns a single page; do not paginate again on the client.
    tbody.innerHTML = filteredData.map(item => {
        const totalFees = item.totalFees || 0;
        const netPaid = item.totalPaid || 0;
        const totalRefund = item.feesRefund || 0;
        const grossPaid = netPaid + totalRefund;
        const actualDue = item.feesDue || 0;
        const extraPaid = netPaid > totalFees ? (netPaid - totalFees) : (actualDue < 0 ? Math.abs(actualDue) : 0);

        //  CHANGE: Determine due date display
        let dueDateDisplay = '-'; // Default for clear fees

        if (actualDue > 0.01) {
            // Fees pending - show due date (prefer computed nextDueDate)
            const dateToShow = item.nextDueDate || item.dueDate;
            if (dateToShow) {
                dueDateDisplay = formatDate(dateToShow);
            } else {
                dueDateDisplay = '<span class="text-muted">Not Set</span>';
            }
        }

        // Determine status (prefer backend payment status)
        const rawStatus = (item.status || '').toString().trim();
        const normalizedStatus = rawStatus.toLowerCase();

        let statusText = rawStatus || (actualDue <= 0.01 ? 'Clear' : 'Pending');
        let statusBadge = 'bg-warning';

        if (normalizedStatus === 'clear') {
            statusBadge = 'bg-success';
            statusText = 'Clear';
        } else if (normalizedStatus === 'overdue') {
            statusBadge = 'bg-danger';
            statusText = 'Overdue';
        } else if (normalizedStatus === 'refund') {
            statusBadge = 'bg-danger';
            statusText = 'Refund';
        } else if (normalizedStatus === 'pending') {
            statusBadge = 'bg-warning';
            statusText = 'Pending';
        } else {
            if (!rawStatus) {
                if (totalRefund > 0 && actualDue > 0.01) {
                    statusBadge = 'bg-danger';
                    statusText = 'Refund';
                } else if (actualDue <= 0.01) {
                    statusBadge = 'bg-success';
                    statusText = 'Clear';
                }
            }
        }

        return `
            <tr>
                <td data-label="REG NO."><strong>${item.regNo || 'N/A'}</strong></td>
                <td data-label="STUDENT NAME">${item.studentName || 'N/A'}</td>
                <td data-label="MOBILE NO.">${item.mobile || 'N/A'}</td>
                <td data-label="TOTAL FEES">₹${totalFees.toLocaleString()}</td>
                <td data-label="DUE AMOUNT" class="${actualDue > 0 ? 'text-danger' : 'text-success'}">
                    <strong>${actualDue < 0 ? `-₹${Math.abs(actualDue).toLocaleString()}` : `₹${actualDue.toLocaleString()}`}</strong>
                    ${extraPaid > 0 ? `<br><small class="text-success fw-bold">(Extra Paid: +₹${extraPaid.toLocaleString()})</small>` : ''}
                    ${totalRefund > 0 ? `<br><small class="text-muted">(Refund: ₹${totalRefund.toLocaleString()})</small>` : ''}
                </td>
                <td data-label="PAID AMOUNT" class="${extraPaid > 0 ? 'text-success' : ''}">
                    <strong>₹${netPaid.toLocaleString()}</strong>
                    ${extraPaid > 0 ? `<br><small class="text-success fw-bold">(+₹${extraPaid.toLocaleString()} Extra)</small>` : ''}
                    ${totalRefund > 0 ? `<br><small class="text-muted">(Gross: ₹${grossPaid.toLocaleString()})</small>` : ''}
                </td>
                <td data-label="DUE DATE">${dueDateDisplay}</td>
                <td data-label="STATUS"><span class="badge ${statusBadge}">${statusText}</span></td>
                <td data-label="COURSE"><span class="badge bg-primary">${item.course || 'N/A'}</span></td>
                <td data-label="ACTIONS">
                    <div class="action-dropdown">
                        <button class="action-btn action-menu-trigger" onclick="toggleActionMenu(event)">
                            <i class="bi bi-three-dots-vertical"></i>
                        </button>
                        <div class="action-menu">
                            <button class="action-menu-item" data-action="update" onclick="openFeeReceipt('${item.regNo}')">
                                <i class="bi bi-receipt text-primary"></i>
                                <span>New Fee Receipt</span>
                            </button>
                            <button class="action-menu-item" data-action="view" onclick="viewReceipts('${item.regNo}')">
                                <i class="bi bi-receipt-cutoff text-info"></i>
                                <span>View Receipts</span>
                            </button>
                            <button class="action-menu-item" data-action="installments" onclick="openFeeInstallments('${item.regNo}')">
                                <i class="bi bi-cash-stack text-success"></i>
                                <span>Fee Installments</span>
                            </button>
                            <button class="action-menu-item" data-action="changestatus" onclick="changeFeesStatus('${item.regNo}')">
                                <i class="bi bi-arrow-repeat text-warning"></i>
                                <span>Change Status</span>
                            </button>
                            <button class="action-menu-item" data-action="delete" onclick="feesRefund('${item.regNo}')">
                                <i class="bi bi-arrow-counterclockwise text-danger"></i>
                                <span>Fees Refund</span>
                            </button>
                        </div>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    updatePagination();
}

async function viewReceipts(regNo) {
    if (!regNo) {
        showError('Registration number is missing');
        return;
    }

    const student = feesData.find(s => s.regNo === regNo);
    if (!student) {
        showError('Student record not found');
        return;
    }

    currentStudentRegNo = regNo;
    const userRole = document.getElementById('currentUserRole')?.value;
    const isSuperAdmin = userRole && (userRole.toUpperCase().replace(/\s+|_/g, '') === 'SUPERADMIN');

    try {
        showLoading('Loading receipts...');

        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) throw new Error('Failed to load receipts');

        const receipts = await response.json();
        Swal.close();

        // Populate modal
        document.getElementById('viewReceiptStudentName').textContent = student.studentName;

        const tbody = document.getElementById('receiptsTableBody');
        if (receipts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No receipts found</td></tr>';
        } else {
            tbody.innerHTML = receipts.map(receipt => {
                //  Check data source to determine if it's old imported data or admission fee
                const isOldData = receipt.dataSource === 'IMPORTED_OLD_DATA' ||
                    receipt.receiptType === 'Old Imported';
                const isAdmissionFee = receipt.receiptType === 'Admission Fee' || 
                    (receipt.notes && receipt.notes.toLowerCase().includes('admission fees paid'));

                const receiptTypeBadge = isAdmissionFee
                    ? '<span class="badge border" style="background-color: #f3e8ff; color: #7e22ce; border-color: #d8b4fe !important;"><i class="bi bi-star-fill me-1" style="font-size: 0.7rem;"></i>Admission Fee</span>'
                    : isOldData
                        ? '<span class="badge bg-secondary">Old Import</span>'
                        : '<span class="badge bg-success">Regular</span>';

                return `
                <tr>
                    <td data-label="RECEIPT NO."><strong>${receipt.receiptNumber || 'N/A'}</strong></td>
                    <td data-label="INVOICE NO.">${receipt.invoiceNumber || 'N/A'}</td>
                    <td data-label="AMOUNT">₹${(receipt.amountReceived || 0).toLocaleString()}</td>
                    <td data-label="DATE">${receipt.receiptDate ? formatDate(receipt.receiptDate) : 'N/A'}</td>
                    <td data-label="MODE"><span class="badge bg-info">${receipt.paymentMode || 'Cash'}</span></td>
                    <td data-label="NOTES">${receipt.notes || '-'}</td>
                    <td data-label="TYPE">${receiptTypeBadge}</td>
                    <td data-label="ACTIONS">
                        <div class="d-flex align-items-center justify-content-end gap-2">
                            <button class="btn btn-sm btn-primary"
                                onclick="viewReceiptPreview('${receipt.receiptNumber}', '${regNo}')"
                                title="View">
                                <i class="bi bi-eye"></i>
                            </button>
                            <button class="btn btn-sm btn-success"
                                onclick="downloadReceiptPDF('${receipt.receiptNumber}', '${regNo}')"
                                title="Download PDF">
                                <i class="bi bi-download"></i>
                            </button>
                            ${!isOldData ? `
                            <button class="btn btn-sm btn-info"
                                onclick="emailReceipt('${receipt.receiptNumber}', '${student.studentName}', '${student.mobile}')"
                                title="Email">
                                <i class="bi bi-envelope"></i>
                            </button>
                            <button class="btn btn-sm btn-warning"
                                onclick="updateFeeReceipt(${receipt.id}, '${regNo}')"
                                title="Edit">
                                <i class="bi bi-pencil"></i>
                            </button>
                            <button class="btn btn-sm btn-danger"
                                onclick="deleteFeeReceipt(${receipt.id}, '${regNo}')"
                                title="Delete">
                                <i class="bi bi-trash"></i>
                            </button>
                            ` : (isSuperAdmin ? `
                            <button class="btn btn-sm btn-info"
                                onclick="emailReceipt('${receipt.receiptNumber}', '${student.studentName}', '${student.mobile}')"
                                title="Email">
                                <i class="bi bi-envelope"></i>
                            </button>
                            <button class="btn btn-sm btn-danger"
                                onclick="deleteOldCollection(${receipt.id}, '${regNo}')"
                                title="Delete">
                                <i class="bi bi-trash"></i>
                            </button>
                            ` : '<span class="text-muted small">View Only</span>')}
                        </div>
                    </td>
                </tr>
            `}).join('');
        }

        const modalElement = document.getElementById('viewReceiptsModal');
        if (!modalElement.classList.contains('show')) {
            let modalInstance = bootstrap.Modal.getInstance(modalElement);
            if (!modalInstance) {
                modalInstance = new bootstrap.Modal(modalElement);
            }
            modalInstance.show();
        }

    } catch (error) {
        Swal.close();
        console.error('Error:', error);
        showError('Failed to load receipts');
    }
}

function toggleActionMenu(event) {
    event.stopPropagation();
    const trigger = event.target.closest('.action-menu-trigger');
    if (trigger && typeof openActionMenuFixed === 'function') {
        openActionMenuFixed(trigger);
    }
}

// Close menus when clicking outside
document.addEventListener('click', function () {
    document.querySelectorAll('.action-menu').forEach(menu => {
        menu.classList.remove('show');
    });
});

function updatePagination() {
    const start = totalElements === 0 ? 0 : ((currentPage - 1) * entriesPerPage) + 1;
    const end = Math.min(currentPage * entriesPerPage, totalElements);

    document.getElementById('entriesStart').textContent = totalElements === 0 ? 0 : start;
    document.getElementById('entriesEnd').textContent = totalElements === 0 ? 0 : end;
    document.getElementById('totalEntries').textContent = totalElements || 0;

    const paginationControls = document.getElementById('paginationControls');
    let paginationHTML = '';

    // Previous button
    paginationHTML += `
        <li class="page-item ${currentPage === 1 ? 'disabled' : ''}">
            <a class="page-link" href="#" onclick="changePage(${currentPage - 1}); return false;">Previous</a>
        </li>
    `;

    // Page numbers
    for (let i = 1; i <= totalPages; i++) {
        if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
            paginationHTML += `
                <li class="page-item ${i === currentPage ? 'active' : ''}">
                    <a class="page-link" href="#" onclick="changePage(${i}); return false;">${i}</a>
                </li>
            `;
        } else if (i === currentPage - 2 || i === currentPage + 2) {
            paginationHTML += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }
    }

    // Next button
    paginationHTML += `
        <li class="page-item ${currentPage === totalPages || totalPages === 0 ? 'disabled' : ''}">
            <a class="page-link" href="#" onclick="changePage(${currentPage + 1}); return false;">Next</a>
        </li>
    `;

    paginationControls.innerHTML = paginationHTML;
}

function changePage(page) {
    if (page >= 1 && page <= totalPages) {
        currentPage = page;
        loadFeesFromBackend();
    }
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    if (typeof dateString === 'string') {
        const clean = dateString.split('T')[0].trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
            const parts = clean.split('-');
            return `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
    }
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return String(dateString);
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
}

// Generate Receipt HTML
function generateReceiptHTML(data) {
    // Convert amount to words
    const amountInWords = numberToWords(data.amountReceived || 0);

    // Format date
    const formatDate = (dateStr) => {
        if (!dateStr) return 'N/A';
        const date = new Date(dateStr);
        return date.toLocaleDateString('en-GB');
    };

    const isAdmFee = (data.receiptType && data.receiptType.toLowerCase().includes('admission')) ||
                     (data.installmentId == null && data.notes && data.notes.toLowerCase().includes('admission fee'));

    return `
        <div class="receipt-container" id="receiptContent">
            <div class="receipt-header">
                <div class="text-center mb-4">
                    <img src="/assets/images/technokraft-logo.png" alt="Logo" style="height: 60px; margin-bottom: 10px;"
                         onerror="this.style.display='none'">
                    <h3 class="mb-1" style="color: #667eea; font-weight: 700;">TechnoKraft Training Solutions</h3>
                    <p class="mb-0 text-muted">Excellence in Technical Education</p>
                    <p class="mb-0 small text-muted">Kanchwala Avenue, College Road, Nashik, Maharashtra - 422005</p>
                    <p class="mb-0 small text-muted">Phone: +91 86456 28278 | Email: info@tts.net.in</p>
                </div>

                <div style="border-top: 3px solid #667eea; border-bottom: 3px solid #667eea; padding: 10px 0; margin: 20px 0;">
                    <h4 class="text-center mb-0" style="color: #1e293b; font-weight: 600;">${isAdmFee ? 'ADMISSION FEE RECEIPT' : 'FEE RECEIPT'}</h4>
                </div>
            </div>

            <div class="receipt-body">
                <div class="row mb-3">
                    <div class="col-6">
                        <p class="mb-1"><strong>Receipt No:</strong> ${data.receiptNumber || 'N/A'}</p>
                        <p class="mb-1"><strong>Invoice No:</strong> ${data.invoiceNumber || 'N/A'}</p>
                    </div>
                    <div class="col-6 text-end">
                        <p class="mb-1"><strong>Date:</strong> ${formatDate(data.receiptDate)}</p>
                    </div>
                </div>

                <div class="student-details" style="background: #f8fafc; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
                    <h6 style="color: #667eea; margin-bottom: 10px; font-weight: 600;">Student Details</h6>
                    <div class="row">
                        <div class="col-6">
                            <p class="mb-1"><strong>Name:</strong> ${data.studentName || 'N/A'}</p>
                            <p class="mb-1"><strong>Reg. No:</strong> ${data.registrationNumber || 'N/A'}</p>
                        </div>
                        <div class="col-6">
                            <p class="mb-1"><strong>Mobile:</strong> ${data.mobile || 'N/A'}</p>
                            <p class="mb-1"><strong>Course:</strong> ${data.course || 'N/A'}</p>
                        </div>
                    </div>
                </div>

                <div class="payment-details" style="border: 2px solid #e2e8f0; border-radius: 8px; padding: 15px; margin-bottom: 20px;">
                    <h6 style="color: #667eea; margin-bottom: 15px; font-weight: 600;">Payment Details</h6>
                    <table class="table table-sm mb-0">
                        <tbody>
                            ${isAdmFee ? `
                            <tr>
                                <td><strong>Receipt Type:</strong></td>
                                <td class="text-end"><span class="badge border" style="background-color: #f3e8ff; color: #7e22ce; border-color: #d8b4fe !important; font-size: 0.85rem;"><i class="bi bi-star-fill me-1" style="font-size: 0.75rem;"></i>Admission Fee</span></td>
                            </tr>
                            ` : ''}
                            <tr>
                                <td><strong>Amount Paid:</strong></td>
                                <td class="text-end"><strong style="font-size: 1.1rem; color: #10b981;">₹${(data.amountReceived || 0).toLocaleString()}</strong></td>
                            </tr>
                            <tr>
                                <td><strong>Amount in Words:</strong></td>
                                <td class="text-end"><em>${amountInWords}</em></td>
                            </tr>
                            <tr>
                                <td><strong>Payment Mode:</strong></td>
                                <td class="text-end">${data.paymentMode || 'Cash'}</td>
                            </tr>
                            ${data.transactionNumber ? `
                            <tr>
                                <td><strong>Transaction ID:</strong></td>
                                <td class="text-end">${data.transactionNumber}</td>
                            </tr>
                            ` : ''}
                            ${data.chequeNumber ? `
                            <tr>
                                <td><strong>Cheque No:</strong></td>
                                <td class="text-end">${data.chequeNumber}</td>
                            </tr>
                            ` : ''}
                            ${data.bankName ? `
                            <tr>
                                <td><strong>Bank Name:</strong></td>
                                <td class="text-end">${data.bankName}</td>
                            </tr>
                            ` : ''}
                            <tr>
                                <td><strong>Total Fees:</strong></td>
                                <td class="text-end">₹${(data.totalFees || 0).toLocaleString()}</td>
                            </tr>
                            ${data.pendingFees > 0.01 ? `
                            <tr>
                                <td><strong style="color: #dc2626;">Current Pending Fees:</strong></td>
                                <td class="text-end"><strong style="color: #dc2626; font-weight: bold;">₹${(data.pendingFees || 0).toLocaleString()}</strong></td>
                            </tr>
                            ` : `
                            <tr style="background-color: #f0fdf4;">
                                <td><strong>Payment Status:</strong></td>
                                <td class="text-end"><strong style="color: #16a34a;">✓ PAID IN FULL</strong></td>
                            </tr>
                            `}
                            ${data.pendingFees > 0.01 && data.nextDueDate ? `
                            <tr>
                                <td><strong style="color: #dc2626;">Next Due Date:</strong></td>
                                <td class="text-end"><strong style="color: #dc2626; font-weight: bold;">${formatDate(data.nextDueDate)}</strong></td>
                            </tr>
                            ` : ''}
                        </tbody>
                    </table>
                </div>

                ${data.notes ? `
                <div class="note-section" style="background: #fef3c7; padding: 10px; border-radius: 6px; border-left: 4px solid #f59e0b; margin-bottom: 20px;">
                    <p class="mb-0 small"><strong>Note:</strong> ${data.notes}</p>
                </div>
                ` : ''}

                <div class="receipt-footer mt-4">
                    <div class="row">
                        <div class="col-6">
                            <div style="border-top: 2px solid #334155; padding-top: 5px; margin-top: 50px;">
                                <p class="mb-0 text-center small"><strong>Student Signature</strong></p>
                            </div>
                        </div>
                        <div class="col-6">
                            <div style="border-top: 2px solid #334155; padding-top: 5px; margin-top: 50px;">
                                <p class="mb-0 text-center small"><strong>Authorized Signature</strong></p>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="text-center mt-4 pt-3" style="border-top: 1px dashed #cbd5e1;">
                    <p class="mb-0 small text-muted">This is a computer-generated receipt and does not require a physical signature.</p>
                    <p class="mb-0 small text-muted">For any queries, please contact us at +91 86456 28278</p>
                </div>
            </div>
        </div>
    `;
}



// Print Receipt Content
function printReceiptContent(htmlContent) {
    const printWindow = window.open('', '_blank', 'width=800,height=600');

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Print Receipt</title>
            <link href="https://cdnjs.cloudflare.com/ajax/libs/bootstrap/5.3.2/css/bootstrap.min.css" rel="stylesheet">
            <style>
                @media print {
                    body {
                        margin: 0;
                        padding: 20px;
                    }
                    .receipt-container {
                        max-width: 800px;
                        margin: 0 auto;
                    }
                    @page {
                        size: A4;
                        margin: 10mm;
                    }
                }
                body {
                    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                }
                .receipt-container {
                    padding: 30px;
                    max-width: 800px;
                    margin: 0 auto;
                }
            </style>
        </head>
        <body>
            ${htmlContent}
            <script>
                window.onload = function() {
                    setTimeout(function() {
                        window.print();
                        window.onafterprint = function() {
                            window.close();
                        };
                    }, 250);
                };
            </script>
        </body>
        </html>
    `);

    printWindow.document.close();
}

function emailReceiptWithPreview(receiptNo, studentName, mobile) {
    const student = feesData.find(s => s.studentName === studentName);

    viewReceiptPreview(receiptNo, student.regNo);
}

function updateReceipt(receiptNo) {
    Swal.fire({
        title: 'Update Receipt',
        html: `
            <div class="text-start">
                <div class="mb-3">
                    <label class="form-label">Receipt No.</label>
                    <input type="text" class="form-control" id="updateReceiptNo" value="${receiptNo}" readonly>
                </div>
                <div class="mb-3">
                    <label class="form-label">Amount</label>
                    <input type="number" class="form-control" id="updateAmount" value="10000" required>
                </div>
                <div class="mb-3">
                    <label class="form-label">Payment Mode</label>
                    <select class="form-select" id="updatePaymentMode">
                        <option value="Cash">Cash</option>
                        <option value="Online">Online</option>
                        <option value="Cheque">Cheque</option>
                    </select>
                </div>
                <div class="mb-3">
                    <label class="form-label">Note</label>
                    <textarea class="form-control" id="updateNote" rows="2"></textarea>
                </div>
            </div>
        `,
        showCancelButton: true,
        confirmButtonText: '<i class="bi bi-check-circle me-2"></i>Update',
        cancelButtonText: 'Cancel',
        confirmButtonColor: '#667eea',
        width: '500px',
        preConfirm: () => {
            const amount = document.getElementById('updateAmount').value;
            if (!amount || amount <= 0) {
                Swal.showValidationMessage('Please enter a valid amount');
                return false;
            }
            return {
                receiptNo: receiptNo,
                amount: amount,
                paymentMode: document.getElementById('updatePaymentMode').value,
                note: document.getElementById('updateNote').value
            };
        }
    }).then((result) => {
        if (result.isConfirmed) {
            // Here you would make API call to update receipt

            Swal.fire({
                icon: 'success',
                title: 'Updated!',
                text: 'Receipt updated successfully',
                confirmButtonColor: '#667eea'
            }).then(() => {
                // Reload receipts
                viewReceipts(currentStudentId);
            });
        }
    });
}



// Generate and print receipt
async function printReceiptWithData(receiptNo, regNo) {
    try {
        // Fetch receipt data
        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            throw new Error('Failed to fetch receipt data');
        }

        const receipts = await response.json();
        const receipt = receipts.find(r => r.receiptNumber === receiptNo);

        if (!receipt) {
            throw new Error('Receipt not found');
        }

        // Generate receipt HTML - use currentPendingFees (live from fees.fees_due) for accurate display
        // Only merge contact info from live student data (mobile, course)
        const student = feesData.find(s => s.regNo === regNo);
        const receiptHTML = generateReceiptHTML({
            ...receipt,
            mobile: student?.mobile || receipt.mobile || 'N/A',
            course: student?.course || receipt.course || 'N/A',
            // BUG FIX: Use currentPendingFees (live fees.fees_due) not pendingFees (stale snapshot stored at payment time)
            pendingFees: receipt.currentPendingFees != null ? receipt.currentPendingFees : (receipt.pendingFees != null ? receipt.pendingFees : 0),
            nextDueDate: receipt.nextDueDate || null
        });
        printReceiptContent(receiptHTML);

    } catch (error) {
        console.error('Error printing receipt:', error);
        Swal.fire({
            icon: 'error',
            title: 'Print Error',
            text: 'Failed to load receipt data for printing',
            confirmButtonColor: '#ef4444'
        });
    }
}

// Toggle Functions
function toggleGstFields() {
    const isChecked = document.getElementById('enableGst').checked;
    document.getElementById('sgstField').style.display = isChecked ? 'block' : 'none';
    document.getElementById('cgstField').style.display = isChecked ? 'block' : 'none';
    document.getElementById('invoiceValueField').style.display = isChecked ? 'block' : 'none';
}

function togglePaymentFields() {
    const mode = document.getElementById('paymentMode').value;

    document.getElementById('bankField').style.display = mode !== 'Cash' ? 'block' : 'none';
    document.getElementById('chequeDateField').style.display = mode === 'Cheque' ? 'block' : 'none';
    document.getElementById('chequeNoField').style.display = mode === 'Cheque' ? 'block' : 'none';
    document.getElementById('ifscField').style.display = mode === 'Online' ? 'block' : 'none';
    document.getElementById('transactionField').style.display = mode === 'Online' ? 'block' : 'none';
    document.getElementById('onlinePaymentField').style.display = mode === 'Online' ? 'block' : 'none';
}

function toggleRefundPaymentFields() {
    const mode = document.getElementById('refundPaymentMode').value;

    document.getElementById('refundBankField').style.display = mode !== 'Cash' ? 'block' : 'none';
    document.getElementById('refundChequeDateField').style.display = mode === 'Cheque' ? 'block' : 'none';
    document.getElementById('refundChequeNoField').style.display = mode === 'Cheque' ? 'block' : 'none';
    document.getElementById('refundIfscField').style.display = mode === 'Online' ? 'block' : 'none';
    document.getElementById('refundTransactionField').style.display = mode === 'Online' ? 'block' : 'none';
    document.getElementById('refundOnlinePaymentField').style.display = mode === 'Online' ? 'block' : 'none';
}

// Save Functions
async function saveReceipt() {
    const regNo = currentStudentRegNo;
    const receiptId = document.getElementById('btnSaveReceipt').dataset.receiptId;
    const isUpdate = !!receiptId;

    if (!regNo) {
        showError('Student information is missing');
        return;
    }

    const nowReceiving = parseFloat(document.getElementById('nowReceiving').value);
    const installmentId = document.getElementById('installment').value;
    const nextDueDate = document.getElementById('nextDueDate').value;

    if (!nowReceiving || nowReceiving <= 0) {
        showError('Please enter a valid amount');
        return;
    }

    const currentFeesDue = parseFloat(document.getElementById('receiptPendingFees').value) || 0;
    // pendingFees = fees remaining AFTER this payment (not before)
    const pendingFeesAfterPayment = Math.max(0, currentFeesDue - nowReceiving);

    const receiptData = {
        regNo: regNo,
        installmentId: installmentId ? parseInt(installmentId) : null, //   Include installment ID
        receiptDate: document.getElementById('receiptDate').value,
        amountReceived: nowReceiving,
        previousPaid: parseFloat(document.getElementById('receivedFees').value) || 0,
        totalFees: parseFloat(document.getElementById('receiptTotalFees').value) || 0,
        pendingFees: pendingFeesAfterPayment,   // AFTER this payment
        gstEnabled: document.getElementById('enableGst').checked,
        sgstPercent: document.getElementById('enableGst').checked ? parseFloat(document.getElementById('sgstPercent').value) : null,
        cgstPercent: document.getElementById('enableGst').checked ? parseFloat(document.getElementById('cgstPercent').value) : null,
        invoiceValue: document.getElementById('enableGst').checked ? parseFloat(document.getElementById('invoiceValue').value) : null,
        paymentMode: document.getElementById('paymentMode').value,
        bankName: document.getElementById('bankName').value || null,
        chequeNumber: document.getElementById('chequeNo').value || null,
        chequeDate: document.getElementById('chequeDate').value || null,
        transactionNumber: document.getElementById('transactionNo').value || null,
        ifscCode: document.getElementById('ifscCode').value || null,
        onlinePaymentMode: document.getElementById('onlinePaymentMode').value || null,
        nextDueDate: nextDueDate || null,       // next installment's due date (null if last installment)
        receiptType: 'Regular',
        notes: document.getElementById('receiptNotes').value || null
    };

    try {
        showLoading(isUpdate ? 'Updating receipt...' : 'Saving receipt...');

        const url = isUpdate ? `/api/fees-manager/receipts/${receiptId}` : '/api/fees-manager/receipts';
        const method = isUpdate ? 'PUT' : 'POST';

        const response = await fetch(url, {
            method: method,
            headers: getCsrfHeaders(),
            body: JSON.stringify(receiptData)
        });

        const result = await response.json();
        Swal.close();

        if (response.ok) {
            // NOTE: Backend recalculateFeesFromTransactions already updated fees correctly.
            // updateFeesTotalPaid() has been REMOVED — it was incorrectly summing
            // old fee_collections (view-only historical data) and overwriting the correct backend value.

            showSuccess(`Fee receipt ${isUpdate ? 'updated' : 'saved'} successfully`);

            // Reset button and title
            delete document.getElementById('btnSaveReceipt').dataset.receiptId;
            document.getElementById('btnSaveReceipt').innerHTML = '<i class="bi bi-check-circle me-2"></i>Save Changes';
            document.querySelector('#feeReceiptModal .modal-title').innerHTML = '<i class="bi bi-receipt me-2"></i>New Fee Receipt';

            bootstrap.Modal.getInstance(document.getElementById('feeReceiptModal')).hide();

            // Reload data
            await loadFeesFromBackend();
        } else {
            throw new Error(result.message || `Failed to ${isUpdate ? 'update' : 'save'} receipt`);
        }

    } catch (error) {
        Swal.close();
        console.error('Error:', error);
        showError(error.message || `Failed to ${isUpdate ? 'update' : 'save'} receipt`);
    }
}

function generateFeeInstallments() {
    const totalReceivable = parseFloat(document.getElementById('feeInstTotalAmount').value) || 0;
    const admFeePaid = parseFloat(document.getElementById('feeInstStudentName')?.dataset?.admissionFeePaid) || 0;
    const targetAmount = (parseFloat(document.getElementById('feeInstTotalInstAmount')?.value) > 0)
        ? parseFloat(document.getElementById('feeInstTotalInstAmount').value)
        : Math.max(0, totalReceivable - admFeePaid);

    const noOfInstallments = parseInt(document.getElementById('feeInstNoOfInstallments').value);
    const daysBetween = parseInt(document.getElementById('feeInstDays').value) || 30;
    const startDate = document.getElementById('feeInstStartDate').value;

    if (!targetAmount && totalReceivable <= 0) {
        showError('Please fill Total Amount');
        return;
    }

    if (!noOfInstallments || !startDate) {
        showError('Please fill all required fields');
        return;
    }

    const amountPerInstallment = targetAmount / noOfInstallments;
    const tbody = document.getElementById('feeInstallmentsBody');
    let currentDate = new Date(startDate);

    tbody.innerHTML = '';

    const creator = getCurrentUser();
    const nowFormatted = formatDisplayDateTime(new Date());

    for (let i = 1; i <= noOfInstallments; i++) {
        const dueDate = new Date(currentDate);
        const formattedDate = dueDate.toISOString().split('T')[0];

        const row = document.createElement('tr');
        row.dataset.createdBy = creator;
        row.dataset.createdTime = nowFormatted;
        row.dataset.updatedBy = '-';
        row.dataset.updatedTime = '-';
        row.style.cursor = 'pointer';

        row.innerHTML = `
            <td>
                <input type="date" class="form-control form-control-sm"
                       value="${formattedDate}"
                       data-installment="${i}">
            </td>
            <td>
                <input type="number" class="form-control form-control-sm"
                       value="${amountPerInstallment.toFixed(2)}"
                       step="0.01"
                       data-installment="${i}">
            </td>
            <td>
                <select class="form-select form-select-sm" data-installment="${i}">
                    <option value="Pending">Pending</option>
                    <option value="Paid">Paid</option>
                    <option value="Overdue">Overdue</option>
                    <option value="Waived">Waived</option>
                </select>
            </td>
            <td>
                <button type="button" class="btn btn-sm btn-danger"
                        onclick="this.closest('tr').remove()">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        `;
        tbody.appendChild(row);

        currentDate.setDate(currentDate.getDate() + daysBetween);
    }

    document.getElementById('feeInstTotalInstAmount').value = targetAmount.toFixed(2);
    showSuccess(`Generated ${noOfInstallments} installments`);
}

async function saveFeeInstallments() {
    const tbody = document.getElementById('feeInstallmentsBody');
    const rows = tbody.querySelectorAll('tr');

    if (rows.length === 0 || rows[0].cells.length === 1) {
        showError('No installments to save');
        return;
    }

    const installments = [];
    let hasInputs = false;

    rows.forEach((row, index) => {
        const dateInput = row.querySelector('input[type="date"]');
        const amountInput = row.querySelector('input[type="number"]');
        const statusSelect = row.querySelector('select');

        // Check if row actually contains inputs
        if (dateInput && amountInput && statusSelect) {
            hasInputs = true;
            installments.push({
                installmentNumber: index + 1,
                dueDate: dateInput.value,
                amount: parseFloat(amountInput.value) || 0,
                status: statusSelect.value
            });
        }
    });

    if (!hasInputs) {
        showError('No new installments found. Use the "Generate" button first if you want to replace current installments.');
        return;
    }

    // Amount-match validation (deducting Admission Fee paid upfront)
    const totalReceivable = parseFloat(document.getElementById('feeInstTotalAmount')?.value) || 0;
    const admissionFeePaid = parseFloat(document.getElementById('feeInstStudentName')?.dataset?.admissionFeePaid) || 0;
    const expectedTotalInst = parseFloat(document.getElementById('feeInstTotalInstAmount')?.value)
        || Math.max(0, totalReceivable - admissionFeePaid)
        || totalReceivable;

    const feeInstSum = installments.reduce((s, i) => s + i.amount, 0);
    const feeInstDiff = Math.round((feeInstSum - expectedTotalInst) * 100) / 100;

    if (feeInstDiff > 0) {
        Swal.fire({
            icon: 'error',
            title: 'Amount Mismatch',
            html: `
                <div class="text-start">
                    <p class="mb-2">The total of all installment amounts <strong class="text-danger">cannot be greater than</strong> the Target Installment Amount.</p>
                    <div class="row g-2" style="font-size:0.88rem;">
                        <div class="col-6 text-muted">Total Receivable:</div>
                        <div class="col-6 fw-bold text-dark">&#8377;${totalReceivable.toFixed(2)}</div>
                        ${admissionFeePaid > 0 ? `
                        <div class="col-6 text-muted">Admission Fee (Deducted):</div>
                        <div class="col-6 fw-bold text-success">- &#8377;${admissionFeePaid.toFixed(2)}</div>
                        <div class="col-6 text-muted">Installments Target:</div>
                        <div class="col-6 fw-bold text-primary">&#8377;${expectedTotalInst.toFixed(2)}</div>
                        ` : ''}
                        <div class="col-6 text-muted">Installments Sum:</div>
                        <div class="col-6 fw-bold text-danger">&#8377;${feeInstSum.toFixed(2)}</div>
                        <div class="col-6 text-muted">Excess:</div>
                        <div class="col-6 fw-bold text-danger">+ &#8377;${feeInstDiff.toFixed(2)}</div>
                    </div>
                    <p class="mt-2 mb-0 text-muted" style="font-size:0.82rem;">Please reduce the installment amounts by &#8377;${feeInstDiff.toFixed(2)} before saving.</p>
                </div>`,
            confirmButtonColor: '#dc2626',
            confirmButtonText: 'Fix Amounts'
        });
        return;
    }

    if (feeInstDiff < 0) {
        const short = Math.abs(feeInstDiff);
        Swal.fire({
            icon: 'warning',
            title: 'Amount Mismatch',
            html: `
                <div class="text-start">
                    <p class="mb-2">The total of all installment amounts <strong class="text-warning">cannot be less than</strong> the Target Installment Amount.</p>
                    <div class="row g-2" style="font-size:0.88rem;">
                        <div class="col-6 text-muted">Total Receivable:</div>
                        <div class="col-6 fw-bold text-dark">&#8377;${totalReceivable.toFixed(2)}</div>
                        ${admissionFeePaid > 0 ? `
                        <div class="col-6 text-muted">Admission Fee (Deducted):</div>
                        <div class="col-6 fw-bold text-success">- &#8377;${admissionFeePaid.toFixed(2)}</div>
                        <div class="col-6 text-muted">Installments Target:</div>
                        <div class="col-6 fw-bold text-primary">&#8377;${expectedTotalInst.toFixed(2)}</div>
                        ` : ''}
                        <div class="col-6 text-muted">Installments Sum:</div>
                        <div class="col-6 fw-bold text-warning">&#8377;${feeInstSum.toFixed(2)}</div>
                        <div class="col-6 text-muted">Shortfall:</div>
                        <div class="col-6 fw-bold text-warning">- &#8377;${short.toFixed(2)}</div>
                    </div>
                    <p class="mt-2 mb-0 text-muted" style="font-size:0.82rem;">Please add &#8377;${short.toFixed(2)} more across the installment rows before saving.</p>
                </div>`,
            confirmButtonColor: '#d97706',
            confirmButtonText: 'Fix Amounts'
        });
        return;
    }

    try {
        showLoading('Saving installments...');

        const response = await fetch(`${API_BASE}/installments/${currentStudentRegNo}`, {
            method: 'POST',
            headers: getCsrfHeaders(),
            body: JSON.stringify({
                registrationNumber: currentStudentRegNo,
                installments: installments
            })
        });

        if (!response.ok) throw new Error('Failed to save installments');

        Swal.close();
        showSuccess('Fee installments saved successfully!');
        bootstrap.Modal.getOrCreateInstance(document.getElementById('feeInstallmentsModal')).hide();
        await loadFeesFromBackend();

    } catch (error) {
        Swal.close();
        console.error('Error:', error);
        showError('Failed to save installments');
    }
}

// Update Fees Total Paid
async function updateFeesTotalPaid(regNo) {
    try {
        // Fetch all receipts for this student
        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            const receipts = await response.json();

            // Calculate total paid from all receipts
            const totalPaid = receipts.reduce((sum, receipt) => {
                return sum + (receipt.amountReceived || 0);
            }, 0);

            // Update fees table
            await fetch(`${API_BASE}/update-total-paid`, {
                method: 'PUT',
                headers: getCsrfHeaders(),
                body: JSON.stringify({
                    regNo: regNo,
                    totalPaid: totalPaid
                })
            });
        }
    } catch (error) {
        console.error('Error updating total paid:', error);
    }
}

function saveAndPrintReceipt() {
    Swal.fire({
        icon: 'success',
        title: 'Success!',
        text: 'Fee receipt saved successfully',
        confirmButtonColor: '#667eea'
    }).then(() => {
        bootstrap.Modal.getInstance(document.getElementById('feeReceiptModal')).hide();
        loadFeesFromBackend();
    });
}

async function saveStatus() {
    const regNo = currentStudentRegNo;

    if (!regNo) {
        showError('Student information is missing');
        return;
    }

    const paymentStatus = document.getElementById('paymentStatus').value;

    if (!paymentStatus) {
        showError('Please select a payment status');
        return;
    }

    try {
        showLoading('Updating status...');

        const response = await fetch(`${API_BASE}/status`, {
            method: 'PUT',
            headers: getCsrfHeaders(),
            body: JSON.stringify({
                registrationNumber: regNo,
                paymentStatus: paymentStatus
            })
        });

        if (!response.ok) {
            throw new Error('Failed to update status');
        }

        Swal.close();
        showSuccess('Fee status updated successfully');

        bootstrap.Modal.getInstance(document.getElementById('changeStatusModal')).hide();

        // Reload fees data
        await loadFeesFromBackend();

    } catch (error) {
        Swal.close();
        console.error('Error updating status:', error);
        showError(error.message || 'Failed to update status');
    }
}

function generateInstallments() {
    const noOfInstallments = parseInt(document.getElementById('noOfInstallments').value);
    const daysGap = parseInt(document.getElementById('daysGap').value);
    const startDate = new Date(document.getElementById('installmentStartDate').value);
    const totalAmt = parseFloat(document.getElementById('installmentTotalAmt').value);

    if (!noOfInstallments || !daysGap || !startDate) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Please fill all required fields',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    const amountPerInstallment = (totalAmt / noOfInstallments).toFixed(2);
    const tbody = document.getElementById('installmentsTableBody');
    let html = '';

    for (let i = 0; i < noOfInstallments; i++) {
        const installmentDate = new Date(startDate);
        installmentDate.setDate(installmentDate.getDate() + (i * daysGap));

        html += `
            <tr>
                <td>${installmentDate.toISOString().split('T')[0]}</td>
                <td>₹${parseFloat(amountPerInstallment).toLocaleString()}</td>
                <td><span class="badge bg-warning">Pending</span></td>
                <td>
                    <button class="btn btn-sm btn-danger" onclick="removeInstallment(this)">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `;
    }

    tbody.innerHTML = html;
    document.getElementById('totalInstallmentAmt').value = totalAmt;
}

function removeInstallment(btn) {
    btn.closest('tr').remove();
}

function saveInstallments() {
    Swal.fire({
        icon: 'success',
        title: 'Success!',
        text: 'Installments saved successfully',
        confirmButtonColor: '#667eea'
    }).then(() => {
        bootstrap.Modal.getInstance(document.getElementById('installmentsModal')).hide();
    });
}

function saveAndPrintRefund() {
    Swal.fire({
        icon: 'success',
        title: 'Success!',
        text: 'Refund saved and printed successfully',
        confirmButtonColor: '#667eea'
    }).then(() => {
        bootstrap.Modal.getInstance(document.getElementById('feesRefundModal')).hide();
        loadFeesFromBackend();
    });
}


// CSV Import/Export Functions
function handleFileSelect(e) {
    const file = e.target.files[0];
    if (file) {
        processCSVFile(file);
    }
}

function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.add('dragover');
}

function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove('dragover');
}

function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove('dragover');

    const file = e.dataTransfer.files[0];
    if (file && file.type === 'text/csv') {
        processCSVFile(file);
    } else {
        Swal.fire({
            icon: 'error',
            title: 'Invalid File',
            text: 'Please upload a valid CSV file',
            confirmButtonColor: '#667eea'
        });
    }
}

function processCSVFile(file) {
    const reader = new FileReader();
    reader.onload = function (e) {
        const text = e.target.result;
        const rows = text.split('\n');
        const headers = rows[0].split(',');

        // Display preview
        const previewHead = document.getElementById('previewTableHead');
        const previewBody = document.getElementById('previewTableBody');

        previewHead.innerHTML = '<tr>' + headers.map(h => `<th>${h.trim()}</th>`).join('') + '</tr>';

        let previewHTML = '';
        for (let i = 1; i < Math.min(6, rows.length); i++) {
            if (rows[i].trim()) {
                const cells = rows[i].split(',');
                previewHTML += '<tr>' + cells.map(c => `<td>${c.trim()}</td>`).join('') + '</tr>';
            }
        }
        previewBody.innerHTML = previewHTML;

        document.getElementById('recordCount').textContent = rows.length - 1;
        document.getElementById('importPreview').style.display = 'block';
        document.getElementById('importBtn').disabled = false;
    };
    reader.readAsText(file);
}

function handleImport() {
    Swal.fire({
        icon: 'success',
        title: 'Success!',
        text: 'Data imported successfully',
        confirmButtonColor: '#667eea'
    });
    bootstrap.Modal.getInstance(document.getElementById('importModal')).hide();
}

function printReceipt(receiptNo) {

    Swal.fire({
        icon: 'info',
        title: 'Print Receipt',
        text: `Printing receipt: ${receiptNo}`,
        confirmButtonColor: '#667eea'
    });
}

async function deleteReceipt(receiptId) {
    const result = await Swal.fire({
        title: 'Are you sure?',
        text: "You won't be able to revert this!",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#667eea',
        cancelButtonColor: '#ef4444',
        confirmButtonText: 'Yes, delete it!'
    });

    if (result.isConfirmed) {
        try {
            const response = await fetch(
                `/api/fees-manager/receipts/${receiptId}`,
                {
                    method: 'DELETE',
                    headers: getCsrfHeaders()
                }
            );

            if (response.ok) {
                Swal.fire({
                    icon: 'success',
                    title: 'Deleted!',
                    text: 'Receipt has been deleted.',
                    confirmButtonColor: '#667eea'
                }).then(() => {
                    // Reload receipts for current student
                    if (typeof currentStudentRegNo !== 'undefined' && currentStudentRegNo) {
                        viewReceipts(currentStudentRegNo);
                    } else if (currentStudentId) {
                        viewReceipts(currentStudentId);
                    }

                    // Refresh main fees table totals/status after backend recalculation
                    loadFeesFromBackend();
                });
            } else {
                throw new Error('Delete failed');
            }

        } catch (error) {
            Swal.fire({
                icon: 'error',
                title: 'Error',
                text: 'Failed to delete receipt',
                confirmButtonColor: '#ef4444'
            });
        }
    }
}

async function deleteOldCollection(id, regNo) {
    const result = await Swal.fire({
        title: 'Are you sure?',
        text: "You are deleting an old imported receipt. This will update the student's due fees!",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#667eea',
        cancelButtonColor: '#ef4444',
        confirmButtonText: 'Yes, delete it!'
    });

    if (result.isConfirmed) {
        try {
            showLoading('Deleting old receipt...');
            const response = await fetch(`/api/fee-collections/${id}`, {
                method: 'DELETE',
                headers: getCsrfHeaders()
            });

            if (response.ok) {
                Swal.fire({
                    icon: 'success',
                    title: 'Deleted!',
                    text: 'Old imported receipt has been deleted.',
                    confirmButtonColor: '#667eea'
                }).then(() => {
                    // Reload receipts for current student
                    viewReceipts(regNo);
                    // Refresh main fees table totals/status after backend recalculation
                    loadFeesFromBackend();
                });
            } else {
                throw new Error('Delete failed');
            }
        } catch (error) {
            Swal.fire({
                icon: 'error',
                title: 'Error',
                text: 'Failed to delete old receipt',
                confirmButtonColor: '#ef4444'
            });
        }
    }
}

// ==================== Modal Functions - Search by admissionId ====================

async function openFeeReceipt(regNo) {
    if (!regNo) {
        showError('Student registration number is missing');
        return;
    }

    //  Check if this is an old student
    const isOldStudent = !regNo.startsWith('REG');

    //  RESET MODAL TITLE FOR NEW RECEIPT
    document.querySelector('#feeReceiptModal .modal-title').innerHTML =
        '<i class="bi bi-receipt me-2"></i>New Fee Receipt';

    //  RESET BUTTON TEXT
    delete document.getElementById('btnSaveReceipt').dataset.receiptId;
    document.getElementById('btnSaveReceipt').innerHTML =
        '<i class="bi bi-check-circle me-2"></i>Save Changes';

    currentStudentRegNo = regNo;
    const student = feesData.find(s => s.regNo === regNo);

    if (!student) {
        showError('Student record not found');
        return;
    }

    // Reset form
    document.getElementById('feeReceiptForm').reset();

    // Prefill notes with logged-in user's name
    const currentUser = document.querySelector('.user-name')?.textContent || 'User';
    document.getElementById('receiptNotes').value = `Created by: ${currentUser.trim()}`;

    // Populate form
    document.getElementById('receiptStudentName').value = student.studentName;
    document.getElementById('receiptTotalFees').value = student.totalFees;
    document.getElementById('receiptPendingFees').value = student.feesDue;
    document.getElementById('receivedFees').value = student.totalPaid;

    // Set today's date
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('receiptDate').value = today;

    //  Handle installments based on student type
    let installmentCount = 0;
    try {
        installmentCount = await loadInstallmentsForReceipt(regNo);
    } catch (e) {
        console.error("Failed to load installments for receipt:", e);
    }

    if (installmentCount === 0 && isOldStudent) {
        // For old students: Make installment optional
        const installmentLabel = document.querySelector('label[for="installment"]');
        if (installmentLabel) {
            // Remove required indicator
            const requiredSpan = installmentLabel.querySelector('.required');
            if (requiredSpan) {
                requiredSpan.remove();
            }
        }

        // Set default "Not Applicable" option
        const installmentSelect = document.getElementById('installment');
        installmentSelect.innerHTML = '<option value="" selected>Not Applicable (Old Student)</option>';
        installmentSelect.disabled = false; // Keep enabled but with NA option

        // For old students, set next due date to 30 days from now
        const nextDate = new Date();
        nextDate.setDate(nextDate.getDate() + 30);
        document.getElementById('nextDueDate').value = nextDate.toISOString().split('T')[0];
    }

    const modalEl = document.getElementById('feeReceiptModal');
    if (!modalEl.classList.contains('show')) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

// Set next installment due date based on existing installments
async function setNextInstallmentDueDate(regNo) {
    try {
        const response = await fetch(`${API_BASE}/installments/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            const installments = await response.json();

            if (installments && installments.length > 0) {
                // Find the last pending or last installment
                const pendingInstallments = installments.filter(i => i.status === 'Pending');

                if (pendingInstallments.length > 0) {
                    // Get the next pending installment date
                    const nextInstallment = pendingInstallments[0];
                    document.getElementById('nextDueDate').value = nextInstallment.dueDate;
                } else {
                    // All paid, calculate next date from last installment
                    const lastInstallment = installments[installments.length - 1];
                    const lastDate = new Date(lastInstallment.dueDate);

                    // Get days gap from fees data
                    const student = feesData.find(s => s.regNo === regNo);
                    const daysGap = student?.daysBetweenInstallments || 30;

                    lastDate.setDate(lastDate.getDate() + daysGap);
                    document.getElementById('nextDueDate').value = lastDate.toISOString().split('T')[0];
                }
            } else {
                // No installments, set 30 days from today
                const nextDate = new Date();
                nextDate.setDate(nextDate.getDate() + 30);
                document.getElementById('nextDueDate').value = nextDate.toISOString().split('T')[0];
            }
        }
    } catch (error) {
        console.error('Error setting next due date:', error);
        // Default to 30 days from today
        const nextDate = new Date();
        nextDate.setDate(nextDate.getDate() + 30);
        document.getElementById('nextDueDate').value = nextDate.toISOString().split('T')[0];
    }
}

/**
 *  Helper: Check if student is old (imported)
 */
function isOldStudent(regNo) {
    return regNo && !regNo.startsWith('REG');
}

/**
 *  Helper: Show/hide installment hint
 */
function toggleInstallmentHint(isOld) {
    const hint = document.getElementById('installmentHint');
    const required = document.getElementById('installmentRequired');

    if (hint) hint.style.display = isOld ? 'block' : 'none';
    if (required) required.style.display = isOld ? 'none' : 'inline';
}

async function emailReceipt(receiptNo, studentName, mobile) {
    // Get regNo from the receipt data
    let studentEmail = '';
    let actualRegNo = null;

    try {
        // First, find the student in feesData by name
        const student = feesData.find(s => s.studentName === studentName);

        if (student) {
            actualRegNo = student.regNo;
        } else {
            console.error(' Student not found in feesData:', studentName);
            showError('Could not find student registration number');
            return;
        }

        // Now fetch admission data using the CORRECT registration number
        const admResponse = await fetch(`/api/admissions/by-regno/${actualRegNo}`, {
            headers: getCsrfHeaders()
        });

        if (admResponse.ok) {
            const admission = await admResponse.json();
            studentEmail = admission.emailPrimary || '';
        }
    } catch (error) {
        console.error('Error fetching email:', error);
    }

    // Close view receipts modal if open
    const viewReceiptsModal = document.getElementById('viewReceiptsModal');
    if (viewReceiptsModal) {
        const modalInstance = bootstrap.Modal.getInstance(viewReceiptsModal);
        if (modalInstance) {
            modalInstance.hide();
        }
    }

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('padding-right');

    await new Promise(resolve => setTimeout(resolve, 400));

    const { value: formValues, isConfirmed } = await Swal.fire({
        title: 'Send Receipt via Email',
        html: `
            <div class="text-start">
                <div class="mb-3">
                    <label class="form-label fw-bold">Receipt No.</label>
                    <input type="text" class="form-control" value="${receiptNo}" readonly
                           style="background-color: #f8f9fa;">
                </div>
                <div class="mb-3">
                    <label class="form-label fw-bold">Student Name <span class="text-danger">*</span></label>
                    <input type="text" class="form-control" id="emailStudentName"
                           value="${studentName}" required>
                </div>
                <div class="mb-3">
                    <label class="form-label fw-bold">Email Address <span class="text-danger">*</span></label>
                    <input type="email" class="form-control" id="emailAddress"
                           placeholder="student@example.com"
                           value="${studentEmail}" required>
                    <small class="text-muted">Receipt will be sent as PDF attachment</small>
                </div>
                <div class="mb-3">
                    <label class="form-label fw-bold">Additional Message (Optional)</label>
                    <textarea class="form-control" id="emailMessage" rows="3"
                              placeholder="Add any additional message..."></textarea>
                </div>
            </div>
        `,
        showCancelButton: true,
        confirmButtonText: '<i class="bi bi-envelope me-2"></i>Send Email',
        cancelButtonText: 'Cancel',
        confirmButtonColor: '#667eea',
        width: '600px',
        showLoaderOnConfirm: true,
        preConfirm: async () => {
            const email = document.getElementById('emailAddress').value.trim();
            const name = document.getElementById('emailStudentName').value.trim();

            // Validation
            if (!email) {
                Swal.showValidationMessage('Please enter an email address');
                return false;
            }
            if (!name) {
                Swal.showValidationMessage('Please enter student name');
                return false;
            }
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                Swal.showValidationMessage('Please enter a valid email address');
                return false;
            }

            if (!actualRegNo) {
                Swal.showValidationMessage('Could not find registration number');
                return false;
            }

            try {

                // Fetch receipt data
                const receiptResponse = await fetch(`${API_BASE}/receipts/${actualRegNo}`, {
                    headers: getCsrfHeaders()
                });

                if (!receiptResponse.ok) {
                    const errorText = await receiptResponse.text();
                    console.error(' Receipt fetch failed:', errorText);
                    Swal.showValidationMessage('Failed to load receipt data');
                    return false;
                }

                const receipts = await receiptResponse.json();
                const receipt = receipts.find(r => r.receiptNumber === receiptNo);

                if (!receipt) {
                    console.error(' Receipt not found in response:', receiptNo);
                    Swal.showValidationMessage('Receipt not found');
                    return false;
                }

                // Get CURRENT fees data from feesData array
                const student = feesData.find(s => s.regNo === actualRegNo);

                // Use currentPendingFees (live from fees.fees_due) for accurate display
                // Only merge contact info (mobile, course, email) from live data
                const receiptData = {
                    ...receipt,
                    mobile: student?.mobile || mobile || 'N/A',
                    course: student?.course || receipt.course || 'N/A',
                    email: email,
                    // BUG FIX: Use currentPendingFees (live fees.fees_due) not pendingFees (stale snapshot stored at payment time)
                    pendingFees: receipt.currentPendingFees != null ? receipt.currentPendingFees : (receipt.pendingFees != null ? receipt.pendingFees : 0),
                    // nextDueDate: ONLY use receipt's own stored value
                    nextDueDate: receipt.nextDueDate || null
                };



    // Generate PDF
    const pdfBase64 = await generateInvoicePDF(receiptData);

    if (!pdfBase64) {
        Swal.showValidationMessage('Failed to generate PDF');
        return false;
    }

    // Validate PDF size
    const pdfSizeKB = Math.round((pdfBase64.length * 3 / 4) / 1024);

    if (pdfSizeKB > 8192) { // 8MB limit for safety
        Swal.showValidationMessage(`PDF too large (${pdfSizeKB}KB). Maximum 8MB allowed.`);
        return false;
    }


    // Increase timeout for large PDFs
    const controller = new AbortController();
    const timeoutMs = 60000; // 60 seconds
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(`${API_BASE}/receipts/${receiptNo}/send-email`, {
            method: 'POST',
            headers: getCsrfHeaders(),
            body: JSON.stringify({
                email: email,
                studentName: name,
                message: document.getElementById('emailMessage').value,
                pdfData: pdfBase64
            }),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        // Better error handling
        if (!response.ok) {
            const contentType = response.headers.get('content-type');
            let errorMessage = 'Failed to send email';

            console.error(' Server response status:', response.status);
            console.error(' Server response headers:',
                Object.fromEntries(response.headers.entries()));

            if (contentType && contentType.includes('application/json')) {
                try {
                    const errorData = await response.json();
                    errorMessage = errorData.message || errorMessage;
                    console.error(' Server error JSON:', errorData);
                } catch (jsonError) {
                    console.error(' Failed to parse error JSON:', jsonError);
                }
            } else {
                const errorText = await response.text();
                console.error(' Server error text:', errorText.substring(0, 500));

                // Check for specific error patterns
                if (errorText.includes('JSON parse error')) {
                    errorMessage = 'Failed to process PDF. Please try again or contact support.';
                } else if (errorText.includes('Unexpected end-of-input')) {
                    errorMessage = 'PDF data was truncated. Please try again.';
                }
            }

            Swal.showValidationMessage(errorMessage);
            return false;
        }

        const result = await response.json();

        return { email, result };

    } catch (error) {
        clearTimeout(timeoutId);

        if (error.name === 'AbortError') {
            // Don't fail - return success as email is processing
            return { email, timeout: true };
        }

        console.error(' Network error:', error);
        console.error(' Error name:', error.name);
        console.error(' Error message:', error.message);
        console.error(' Error stack:', error.stack);

        Swal.showValidationMessage('Network error: ' + error.message);
        return false;
    }
} catch (error) {
    console.error(' Error in email process:', error);
    console.error(' Error type:', error.constructor.name);
    console.error(' Error details:', error);
    Swal.showValidationMessage('Unexpected error: ' + error.message);
    return false;
}
        }
    });

if (isConfirmed && formValues) {
    let message = `Receipt is being sent to: <p class="fw-bold text-primary">${formValues.email}</p>`;

    if (formValues.timeout) {
        message += '<p class="small text-muted">⏳ Request timed out but email is being processed in background.</p>';
    } else {
        message += '<p class="small text-muted">Please check your inbox in a few moments</p>';
    }

    Swal.fire({
        icon: 'success',
        title: 'Email Sent!',
        html: message,
        confirmButtonColor: '#667eea'
    });
}
}

function changeStatus(admissionId) {
    if (!admissionId) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student admission ID is missing',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    currentStudentId = admissionId;
    new bootstrap.Modal(document.getElementById('changeStatusModal')).show();
}


//  manageInstallments function
function manageInstallments(admissionId) {
    if (!admissionId) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student admission ID is missing',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    currentStudentId = admissionId;
    const student = feesData.find(s => s.admissionId === admissionId);

    if (!student) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student record not found',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    document.getElementById('installmentTotalAmt').value = student.totalFees;
    document.getElementById('totalInstallmentAmt').value = student.totalFees;

    new bootstrap.Modal(document.getElementById('installmentsModal')).show();
}

//  feesRefund function
function feesRefund(regNo) {

    if (!regNo) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student registration number is missing',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    currentStudentRegNo = regNo;
    const student = feesData.find(s => s.regNo === regNo);

    if (!student) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student record not found',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    document.getElementById('refundStudentName').value = student.studentName;
    document.getElementById('refundTotalFees').value = student.totalFees;
    document.getElementById('refundPaidFees').value = student.totalPaid;
    document.getElementById('refundPendingFees').value = student.feesDue;

    loadRefundHistory(regNo);

    new bootstrap.Modal(document.getElementById('feesRefundModal')).show();
}

async function updateFeeReceipt(receiptId, regNo) {
    try {
        showLoading('Loading receipt...');

        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) throw new Error('Failed to load receipt');

        const receipts = await response.json();
        const receipt = receipts.find(r => r.id === receiptId);

        if (!receipt) throw new Error('Receipt not found');

        Swal.close();

        // Close view receipts modal
        bootstrap.Modal.getInstance(document.getElementById('viewReceiptsModal')).hide();

        //  CHANGE MODAL TITLE
        document.querySelector('#feeReceiptModal .modal-title').innerHTML =
            '<i class="bi bi-pencil-square me-2"></i>Update Fee Receipt';

        // Open fee receipt modal with data
        currentStudentRegNo = regNo;
        const student = feesData.find(s => s.regNo === regNo);

        // Populate form
        document.getElementById('receiptStudentName').value = student.studentName;
        document.getElementById('receiptTotalFees').value = student.totalFees;
        document.getElementById('receiptPendingFees').value = student.feesDue;
        document.getElementById('receivedFees').value = receipt.previousPaid || 0;
        document.getElementById('nowReceiving').value = receipt.amountReceived;
        document.getElementById('receiptDate').value = receipt.receiptDate;
        document.getElementById('paymentMode').value = receipt.paymentMode;
        
        // Prefill notes with logged-in user's name (append or set as update info)
        const currentUser = document.querySelector('.user-name')?.textContent || 'User';
        const updateInfo = `Updated by: ${currentUser.trim()}`;
        const existingNotes = receipt.notes || '';
        document.getElementById('receiptNotes').value = existingNotes 
            ? `${existingNotes} | ${updateInfo}`
            : updateInfo;

        if (receipt.nextDueDate) {
            document.getElementById('nextDueDate').value = receipt.nextDueDate;
        }

        togglePaymentFields();

        if (receipt.bankName) document.getElementById('bankName').value = receipt.bankName;
        if (receipt.chequeNumber) document.getElementById('chequeNo').value = receipt.chequeNumber;
        if (receipt.chequeDate) document.getElementById('chequeDate').value = receipt.chequeDate;
        if (receipt.transactionNumber) document.getElementById('transactionNo').value = receipt.transactionNumber;
        if (receipt.ifscCode) document.getElementById('ifscCode').value = receipt.ifscCode;
        if (receipt.onlinePaymentMode) document.getElementById('onlinePaymentMode').value = receipt.onlinePaymentMode;

        // Load installments
        await loadInstallmentsForReceipt(regNo, receipt.installmentId);

        // Store receipt ID for update
        document.getElementById('btnSaveReceipt').dataset.receiptId = receiptId;
        document.getElementById('btnSaveReceipt').innerHTML = '<i class="bi bi-arrow-repeat me-2"></i>Update Receipt';

        new bootstrap.Modal(document.getElementById('feeReceiptModal')).show();

    } catch (error) {
        Swal.close();
        console.error('Error:', error);
        showError('Failed to load receipt for update');
    }
}

async function deleteFeeReceipt(receiptId, regNo) {
    const result = await Swal.fire({
        title: 'Delete Receipt?',
        text: 'Are you sure you want to delete this receipt? This will revert the payment and recalculate the fees ledger.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#6b7280',
        confirmButtonText: '<i class="bi bi-trash me-2"></i>Yes, Delete',
        cancelButtonText: 'Cancel'
    });

    if (!result.isConfirmed) return;

    try {
        showLoading('Deleting receipt...');

        const response = await fetch(`${API_BASE}/receipts/${receiptId}`, {
            method: 'DELETE',
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.message || 'Failed to delete receipt');
        }

        Swal.fire({
            icon: 'success',
            title: 'Deleted!',
            text: 'Receipt deleted and fees recalculated successfully.',
            timer: 1500,
            showConfirmButton: false
        });

        // Refresh view receipts modal and main fees table
        if (typeof viewReceipts === 'function') {
            await viewReceipts(regNo);
        }
        if (typeof loadFeesData === 'function') {
            await loadFeesData();
        }
    } catch (error) {
        console.error('Error deleting receipt:', error);
        Swal.fire({
            icon: 'error',
            title: 'Delete Failed',
            text: error.message || 'Could not delete receipt',
            confirmButtonColor: '#ef4444'
        });
    }
}

async function deleteOldCollection(collectionId, regNo) {
    const result = await Swal.fire({
        title: 'Delete Old Record?',
        text: 'Are you sure you want to delete this historical collection record?',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#6b7280',
        confirmButtonText: '<i class="bi bi-trash me-2"></i>Yes, Delete',
        cancelButtonText: 'Cancel'
    });

    if (!result.isConfirmed) return;

    try {
        showLoading('Deleting record...');

        const response = await fetch(`/api/fee-collections/${collectionId}`, {
            method: 'DELETE',
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.message || 'Failed to delete record');
        }

        Swal.fire({
            icon: 'success',
            title: 'Deleted!',
            text: 'Old collection record deleted successfully.',
            timer: 1500,
            showConfirmButton: false
        });

        // Refresh view receipts modal and main fees table
        if (typeof viewReceipts === 'function') {
            await viewReceipts(regNo);
        }
        if (typeof loadFeesData === 'function') {
            await loadFeesData();
        }
    } catch (error) {
        console.error('Error deleting old collection:', error);
        Swal.fire({
            icon: 'error',
            title: 'Delete Failed',
            text: error.message || 'Could not delete record',
            confirmButtonColor: '#ef4444'
        });
    }
}

window.deleteFeeReceipt = deleteFeeReceipt;
window.deleteOldCollection = deleteOldCollection;

async function loadInstallmentsForReceipt(regNo, selectedInstallmentId = null) {
    try {
        const response = await fetch(`${API_BASE}/installments/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (response.ok) {
            const installments = await response.json();
            const select = document.getElementById('installment');

            // Store all installments for next due date calculation
            select.dataset.allInstallments = JSON.stringify(installments);

            // Bind change listener once
            select.removeEventListener('change', updateNextDueDateFromInstallment);
            select.addEventListener('change', updateNextDueDateFromInstallment);

            if (!installments || installments.length === 0) {
                // If student has no installments at all
                select.innerHTML = '<option value="" selected>N/A</option>';
                const nowReceivingInput = document.getElementById('nowReceiving');
                if (nowReceivingInput) nowReceivingInput.value = '';
                const nextDueDateInput = document.getElementById('nextDueDate');
                if (nextDueDateInput) nextDueDateInput.value = '';
                return 0;
            }

            // Show pending, overdue, or currently selected installment (e.g. during edit)
            const pendingInstallments = installments.filter(i => 
                i.status === 'Pending' || 
                i.status === 'Overdue' || 
                (selectedInstallmentId && String(i.id) === String(selectedInstallmentId))
            );

            if (pendingInstallments.length === 0) {
                // If all installments are paid
                select.innerHTML = '<option value="" selected>N/A (All Paid)</option>';
                const nowReceivingInput = document.getElementById('nowReceiving');
                if (nowReceivingInput) nowReceivingInput.value = '';
                const nextDueDateInput = document.getElementById('nextDueDate');
                if (nextDueDateInput) nextDueDateInput.value = '';
                return installments.length;
            }

            select.innerHTML = '<option value="">-- Select Installment --</option>';

            pendingInstallments.forEach(inst => {
                const option = document.createElement('option');
                option.value = inst.id;
                // Add status suffix if not Pending/Overdue (e.g., Paid) so it's clear
                const statusStr = (inst.status !== 'Pending' && inst.status !== 'Overdue') ? ` [${inst.status}]` : '';
                option.textContent = `Installment ${inst.installmentNumber} - ₹${inst.amount.toFixed(2)} (Due: ${inst.dueDate})${statusStr}`;
                option.dataset.installmentNumber = inst.installmentNumber;
                option.dataset.dueDate = inst.dueDate;
                option.dataset.amount = inst.amount;
                select.appendChild(option);
            });

            // Add N/A option at the end
            const naOption = document.createElement('option');
            naOption.value = '';
            naOption.textContent = 'N/A';
            select.appendChild(naOption);

            // Pre-select or set value
            if (selectedInstallmentId) {
                select.value = selectedInstallmentId;
            } else if (pendingInstallments.length > 0) {
                select.value = pendingInstallments[0].id;
                updateNextDueDateFromInstallment();
            }
            return installments.length;
        }
        return 0;
    } catch (error) {
        console.error('Error loading installments:', error);
        return 0;
    }
}

// New function to auto-update next due date and amount received
function updateNextDueDateFromInstallment() {
    const select = document.getElementById('installment');
    const nextDueDateInput = document.getElementById('nextDueDate');
    const nowReceivingInput = document.getElementById('nowReceiving');

    const selectedOption = select.options[select.selectedIndex];

    if (!selectedOption || !selectedOption.value) {
        // Clear inputs when N/A or empty is selected
        nextDueDateInput.value = '';
        return;
    }

    // Auto-update amount from selected installment
    if (selectedOption.dataset.amount) {
        nowReceivingInput.value = parseFloat(selectedOption.dataset.amount).toFixed(2);
    }

    const currentInstallmentNumber = parseInt(selectedOption.dataset.installmentNumber);
    const allInstallments = JSON.parse(select.dataset.allInstallments || '[]');

    // Find the NEXT installment (current + 1)
    const nextInstallment = allInstallments.find(
        inst => inst.installmentNumber === currentInstallmentNumber + 1
    );

    if (nextInstallment) {
        // Set next installment's due date
        nextDueDateInput.value = nextInstallment.dueDate;
    } else {
        // This is the last installment - clear next due date
        nextDueDateInput.value = '';
    }
}

// ==================== Save Refund ====================

async function saveRefund() {
    const regNo = currentStudentRegNo;

    if (!regNo) {
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Student information is missing',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    const refundAmount = parseFloat(document.getElementById('refundAmount').value);

    if (!refundAmount || refundAmount <= 0) {
        Swal.fire({
            icon: 'error',
            title: 'Validation Error',
            text: 'Please enter a valid refund amount',
            confirmButtonColor: '#667eea'
        });
        return;
    }

    // VALIDATE NOTE FIELD
    const notes = document.getElementById('refundNotes').value?.trim();
    if (!notes || notes.length === 0) {
        Swal.fire({
            icon: 'error',
            title: 'Validation Error',
            text: 'Please enter a note/reason for the refund',
            confirmButtonColor: '#667eea'
        });
        return;
    }


    const refundData = {
        regNo: regNo,
        refundDate: document.getElementById('refundDate').value,
        refundAmount: refundAmount,
        totalFees: parseFloat(document.getElementById('refundTotalFees').value) || 0,
        paidFees: parseFloat(document.getElementById('refundPaidFees').value) || 0,
        pendingFees: parseFloat(document.getElementById('refundPendingFees').value) || 0,
        paymentMode: document.getElementById('refundPaymentMode').value,
        bankName: document.getElementById('refundBankName').value || null,
        chequeNumber: document.getElementById('refundChequeNo').value || null,
        chequeDate: document.getElementById('refundChequeDate').value || null,
        transactionNumber: document.getElementById('refundTransactionNo').value || null,
        ifscCode: document.getElementById('refundIfscCode').value || null,
        onlinePaymentMode: document.getElementById('refundOnlinePaymentMode').value || null,
        paymentClear: document.getElementById('refundPaymentClear').value === 'true',
        notes: document.getElementById('refundNotes').value || null
    };

    try {
        Swal.fire({
            title: 'Saving...',
            text: 'Please wait while we process the refund',
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading()
        });

        const response = await fetch('/api/fees-manager/refunds', {
            method: 'POST',
            headers: getCsrfHeaders(),
            body: JSON.stringify(refundData)
        });

        const result = await response.json();

        Swal.close();

        if (response.ok) {
            Swal.fire({
                icon: 'success',
                title: 'Success!',
                text: 'Refund saved successfully',
                confirmButtonColor: '#667eea'
            }).then(() => {
                bootstrap.Modal.getInstance(document.getElementById('feesRefundModal')).hide();
                loadFeesFromBackend();
            });
        } else {
            throw new Error(result.message || 'Failed to save refund');
        }

    } catch (error) {
        Swal.close();
        console.error('Error saving refund:', error);
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: error.message || 'Failed to save refund',
            confirmButtonColor: '#ef4444'
        });
    }
}

// ==================== Download Receipt PDF ====================

async function downloadReceiptPDF(receiptNo, regNo) {
    try {
        showLoading('Generating PDF...');

        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: Failed to load receipt`);
        }

        const receipts = await response.json();
        const receipt = receipts.find(r => r.receiptNumber === receiptNo);

        if (!receipt) {
            throw new Error(`Receipt ${receiptNo} not found in response`);
        }

        // Use currentPendingFees (live from fees.fees_due) for accurate display
        // Only merge contact info from live student and admission data
        const student = feesData.find(s => s.regNo === regNo);

        let email = 'N/A';
        try {
            const admResponse = await fetch(`/api/admissions/by-regno/${regNo}`, {
                headers: getCsrfHeaders()
            });
            if (admResponse.ok) {
                const admission = await admResponse.json();
                email = admission.emailPrimary || 'N/A';
            }
        } catch (e) {
            console.error('Error fetching email for PDF:', e);
        }

        const receiptData = {
            ...receipt,
            mobile: student?.mobile || receipt.mobile || 'N/A',
            course: student?.course || receipt.course || 'N/A',
            email: email,
            // BUG FIX: Use currentPendingFees (live fees.fees_due) not pendingFees (stale snapshot stored at payment time)
            pendingFees: receipt.currentPendingFees != null ? receipt.currentPendingFees : (receipt.pendingFees != null ? receipt.pendingFees : 0),
            // nextDueDate: ONLY use receipt's own stored value
            nextDueDate: receipt.nextDueDate || null
        };

        const pdfBase64 = await generateInvoicePDF(receiptData);

        if (!pdfBase64) {
            throw new Error('Failed to generate PDF');
        }

        const byteCharacters = atob(pdfBase64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: 'application/pdf' });

        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `Receipt_${receiptNo || 'N/A'}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);

        Swal.close();

    } catch (error) {
        Swal.close();
        console.error('Error in downloadReceiptPDF:', error);
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: error.message || 'Failed to download receipt PDF',
            confirmButtonColor: '#ef4444'
        });
    }
}

// ==================== View Receipt Preview ====================

async function viewReceiptPreview(receiptNo, regNo) {
    try {
        showLoading('Loading receipt...');

        const response = await fetch(`${API_BASE}/receipts/${regNo}`, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: Failed to load receipt`);
        }

        const receipts = await response.json();
        const receipt = receipts.find(r => r.receiptNumber === receiptNo);

        if (!receipt) {
            throw new Error(`Receipt ${receiptNo} not found in response`);
        }

        // Use currentPendingFees (live from fees.fees_due) for accurate display
        // Only merge contact info from live student data
        const student = feesData.find(s => s.regNo === regNo);

        Swal.close();

        const receiptHTML = generateReceiptHTML({
            ...receipt,
            mobile: student?.mobile || receipt.mobile || 'N/A',
            course: student?.course || receipt.course || 'N/A',
            // BUG FIX: Use currentPendingFees (live fees.fees_due) not pendingFees (stale snapshot stored at payment time)
            pendingFees: receipt.currentPendingFees != null ? receipt.currentPendingFees : (receipt.pendingFees != null ? receipt.pendingFees : 0),
            nextDueDate: receipt.nextDueDate || null
        });

        Swal.fire({
            title: 'Fee Receipt Preview',
            html: receiptHTML,
            width: '800px',
            showCloseButton: true,
            showCancelButton: true,
            showConfirmButton: true,
            confirmButtonText: '<i class="bi bi-printer me-2"></i>Print Receipt',
            cancelButtonText: '<i class="bi bi-envelope me-2"></i>Send via Email',
            confirmButtonColor: '#667eea',
            cancelButtonColor: '#10b981',
            reverseButtons: true,
            customClass: {
                htmlContainer: 'receipt-preview-container'
            }
        }).then((result) => {
            if (result.isConfirmed) {
                printReceiptContent(receiptHTML);
            } else if (result.dismiss === Swal.DismissReason.cancel) {
                emailReceipt(receiptNo, receipt.studentName, student?.mobile);
            }
        });

    } catch (error) {
        Swal.close();
        console.error(' Error in viewReceiptPreview:', error);
        Swal.fire({
            icon: 'error',
            title: 'Error',
            text: error.message || 'Failed to load receipt',
            confirmButtonColor: '#ef4444'
        });
    }
}

/**
 * Generate professional invoice PDF from receipt data
 *  Now uses CURRENT pending fees and due date instead of historical data
 */
async function generateInvoicePDF(receiptData) {
    return new Promise((resolve, reject) => {
        try {
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({
                orientation: 'p',
                unit: 'mm',
                format: 'a4',
                compress: true
            });

            const pageWidth = doc.internal.pageSize.getWidth();
            const margin = 15;
            let y = 15;

            // ===== ADD LOGO =====
            const logoUrl = '/assets/images/tts-logo-ev.png';
            try {
                doc.addImage(logoUrl, 'PNG', margin, y, 20, 25, undefined, 'FAST');
            } catch (e) {
                console.warn('Logo not found:', e);
            }

            // ===== HEADER - Company Info =====
            doc.setFontSize(16);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(0, 0, 0);
            doc.text('TechnoKraft Training Solutions', margin + 30, y + 6);

            y += 10;
            doc.setFontSize(9);
            doc.setFont('helvetica', 'normal');
            doc.text('1st Floor, Kanchwala Avenue, Above Viju\'s Dabeli', margin + 30, y);

            y += 4;
            doc.text('College Road, Nashik, Maharashtra - 422005', margin + 30, y);

            y += 4;
            doc.text('Phone: +91 02532312447 | Email: info@tts.net.in', margin + 30, y);

            y += 12;

            // ===== TITLE BAR =====
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.5);
            doc.line(margin, y, pageWidth - margin, y);

            y += 10;
            doc.setFontSize(14);
            doc.setFont('helvetica', 'bold');
            doc.text('FEES RECEIPT', pageWidth / 2, y, { align: 'center' });

            y += 6;
            doc.line(margin, y, pageWidth - margin, y);
            y += 10;

            // ===== TABLE SETUP =====
            const rowHeight = 9;
            const fullWidth = pageWidth - 2 * margin;
            const halfWidth = fullWidth / 2;
            const labelWidth = 45;
            const valueWidth = halfWidth - labelWidth;

            doc.setFontSize(10);
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.3);

            // ===== ROW 1: Receipt Date & Receipt No =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Receipt Date:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(formatDate(receiptData.receiptDate), margin + labelWidth + 2, y + 6);

            doc.rect(margin + halfWidth, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Receipt No:', margin + halfWidth + 2, y + 6);

            doc.rect(margin + halfWidth + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(receiptData.receiptNumber || 'N/A', margin + halfWidth + labelWidth + 2, y + 6);

            y += rowHeight;

            // ===== ROW 2: Invoice No & Reg. No =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Invoice No:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(receiptData.invoiceNumber || 'N/A', margin + labelWidth + 2, y + 6);

            doc.rect(margin + halfWidth, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Reg. No:', margin + halfWidth + 2, y + 6);

            doc.rect(margin + halfWidth + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(receiptData.registrationNumber || 'N/A', margin + halfWidth + labelWidth + 2, y + 6);

            y += rowHeight;

            // ===== ROW 3: Student Name (full width) =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Student Name:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(receiptData.studentName || 'N/A', margin + labelWidth + 2, y + 6);

            y += rowHeight;

            // ===== ROW 4: Contact No & Email =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Contact No:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(receiptData.mobile || 'N/A', margin + labelWidth + 2, y + 6);

            doc.rect(margin + halfWidth, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Email:', margin + halfWidth + 2, y + 6);

            doc.rect(margin + halfWidth + labelWidth, y, valueWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            const emailText = receiptData.email || 'N/A';
            doc.text(emailText, margin + halfWidth + labelWidth + 2, y + 6);
            doc.setFontSize(10);

            y += rowHeight;

            // ===== ROW 5: Courses (full width, dynamic height) =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Courses:', margin + 2, y + 6);

            const courseText = receiptData.course || 'N/A';
            const maxCourseWidth = fullWidth - labelWidth - 4;
            const splitCourse = doc.splitTextToSize(courseText, maxCourseWidth);
            const courseHeight = Math.max(rowHeight, splitCourse.length * 5 + 4);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, courseHeight);
            doc.setFont('helvetica', 'normal');
            doc.text(splitCourse, margin + labelWidth + 2, y + 6);

            y += courseHeight;

            // ===== ROW 6: Amount Received =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Amount Received:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text('Rs. ' + formatCurrency(receiptData.amountReceived), margin + labelWidth + 2, y + 6);

            y += rowHeight;

            // ===== ROW 7: Amount in Words =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Amount (in words):', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            doc.setFont('helvetica', 'italic');
            doc.setFontSize(9);
            doc.text(numberToWords(receiptData.amountReceived), margin + labelWidth + 2, y + 6);

            y += rowHeight;
            doc.setFontSize(10);

            // ===== PAYMENT DETAILS =====
            const paymentRows = [
                ['Payment Mode:', receiptData.paymentMode || 'Cash'],
                ['Cheque No:', receiptData.chequeNumber || 'NA'],
                ['Cheque Dated:', receiptData.chequeDate ? formatDate(receiptData.chequeDate) : 'NA'],
                ['Bank Name:', receiptData.bankName || 'NA'],
                ['IFSC Code:', receiptData.ifscCode || 'NA'],
                ['Online Tranx. No:', receiptData.transactionNumber || 'NA']
            ];

            paymentRows.forEach(([label, value]) => {
                doc.rect(margin, y, labelWidth, rowHeight);
                doc.setFont('helvetica', 'bold');
                doc.text(label, margin + 2, y + 6);

                doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
                doc.setFont('helvetica', 'normal');
                doc.text(value, margin + labelWidth + 2, y + 6);

                y += rowHeight;
            });

            // =====  Due Date Row - Show "Paid in Full" when fees are zero =====
            const dueDateValue = (receiptData.nextDueDate && receiptData.pendingFees > 0.01)
                ? formatDate(receiptData.nextDueDate)
                : (receiptData.pendingFees > 0.01 ? 'N/A' : 'Paid in Full');

            doc.rect(margin, y, labelWidth, rowHeight);
            if (receiptData.pendingFees > 0.01) {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(220, 38, 38); // Red color
            } else {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(0, 0, 0);
            }
            doc.text('Due Date:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            if (receiptData.pendingFees > 0.01) {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(220, 38, 38); // Red color
            } else {
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(0, 0, 0);
            }
            doc.text(dueDateValue, margin + labelWidth + 2, y + 6);

            y += rowHeight;
            doc.setTextColor(0, 0, 0);
            doc.setFont('helvetica', 'normal');

            // =====  Due Fees Row - Show "Rs. 0.00 (Paid in Full)" when fees are zero =====
            const dueFeesValue = receiptData.pendingFees > 0.01
                ? 'Rs. ' + formatCurrency(receiptData.pendingFees || 0)
                : 'Rs. 0.00 (Paid in Full)';

            doc.rect(margin, y, labelWidth, rowHeight);
            if (receiptData.pendingFees > 0.01) {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(220, 38, 38); // Red color
            } else {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(0, 0, 0);
            }
            doc.text('Due Fees:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            if (receiptData.pendingFees > 0.01) {
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(220, 38, 38); // Red color
            } else {
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(0, 0, 0);
            }
            doc.text(dueFeesValue, margin + labelWidth + 2, y + 6);

            y += rowHeight;
            doc.setTextColor(0, 0, 0);
            doc.setFont('helvetica', 'normal');

            // ===== Total Fees Row =====
            doc.rect(margin, y, labelWidth, rowHeight);
            doc.setFont('helvetica', 'bold');
            doc.text('Total Fees:', margin + 2, y + 6);

            doc.rect(margin + labelWidth, y, fullWidth - labelWidth, rowHeight);
            doc.setFont('helvetica', 'normal');
            doc.text('Rs. ' + formatCurrency(receiptData.totalFees || 0), margin + labelWidth + 2, y + 6);

            y += rowHeight;
            y += 3; // Extra spacing before terms

            // ===== TERMS & CONDITIONS =====
            const termsHeight = 32;
            doc.rect(margin, y, fullWidth, termsHeight);

            y += 6;
            doc.setFontSize(9);
            doc.setFont('helvetica', 'bold');
            doc.text('Terms and Conditions:', margin + 3, y);

            y += 5;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            const terms = [
                'This receipt of fees is an acknowledgement of the payment made to TechnoKraft Training Solutions.',
                'Present this receipt of fees whenever demanded.',
                'Fees once paid is neither refundable nor transferable under any circumstances.',
                'This is a computer generated voucher, signature is not required.'
            ];

            terms.forEach(term => {
                const wrappedTerm = doc.splitTextToSize(term, fullWidth - 6);
                doc.text(wrappedTerm, margin + 3, y);
                y += wrappedTerm.length * 4.5;
            });

            y += 10;

            // ===== FOOTER =====
            doc.setFontSize(7);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(100, 100, 100);
            doc.text('Generated on ' + formatDate(new Date()), pageWidth / 2, y, { align: 'center' });

            const pdfBase64 = doc.output('dataurlstring').split(',')[1];
            resolve(pdfBase64);

        } catch (error) {
            console.error(' Error generating PDF:', error);
            reject(error);
        }
    });
}

// ==================== HELPER FUNCTIONS ====================

function formatCurrency(amount) {
    if (!amount) return '0.00';
    return parseFloat(amount).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function numberToWords(num) {
    if (!num || num === 0) return 'Zero Rupees Only';

    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];

    function convertLessThanThousand(n) {
        if (n === 0) return '';
        if (n < 10) return ones[n];
        if (n < 20) return teens[n - 10];
        if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '');
        return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + convertLessThanThousand(n % 100) : '');
    }

    num = Math.floor(num);

    if (num < 1000) return convertLessThanThousand(num) + ' Rupees Only';
    if (num < 100000) {
        const thousands = Math.floor(num / 1000);
        const remainder = num % 1000;
        return convertLessThanThousand(thousands) + ' Thousand' +
            (remainder !== 0 ? ' ' + convertLessThanThousand(remainder) : '') + ' Rupees Only';
    }

    const lakhs = Math.floor(num / 100000);
    const remainder = num % 100000;
    const thousands = Math.floor(remainder / 1000);
    const hundreds = remainder % 1000;

    let result = convertLessThanThousand(lakhs) + ' Lakh';
    if (thousands > 0) result += ' ' + convertLessThanThousand(thousands) + ' Thousand';
    if (hundreds > 0) result += ' ' + convertLessThanThousand(hundreds);

    return result + ' Rupees Only';
}

// ==================== EXPORT (ALL FILTERED ROWS) ====================

async function fetchAllFeesForExport() {
    try {
        showLoading('Fetching export data...');

        const params = new URLSearchParams({
            sortBy: 'admissionDate',
            sortDirection: 'DESC'
        });

        appendFeesFilterParams(params);

        const queryString = params.toString();
        const url = `/api/fees-manager/export${queryString ? '?' + queryString : ''}`;

        const response = await fetch(url, {
            headers: getCsrfHeaders()
        });

        if (!response.ok) {
            throw new Error(`Failed to fetch export data (status ${response.status})`);
        }

        const feesList = await response.json();

        Swal.close();

        if (!feesList || feesList.length === 0) {
            showError('No data available to export');
            return null;
        }

        // Ensure strict chronological ordering by admissionDate descending, then admissionId/registrationNumber descending
        feesList.sort((a, b) => {
            const dateA = a.admissionDate || '';
            const dateB = b.admissionDate || '';
            if (dateA !== dateB) {
                if (!dateA) return 1;
                if (!dateB) return -1;
                return dateB.localeCompare(dateA);
            }
            const admA = a.admissionId != null ? Number(a.admissionId) : -1;
            const admB = b.admissionId != null ? Number(b.admissionId) : -1;
            if (admA !== admB) {
                return admB - admA;
            }
            const regA = a.registrationNumber || '';
            const regB = b.registrationNumber || '';
            return regB.localeCompare(regA, undefined, { numeric: true });
        });

        return feesList;
    } catch (error) {
        Swal.close();
        console.error('Export error:', error);
        showError('Failed to fetch data: ' + (error.message || 'Unknown error'));
        return null;
    }
}

function buildFeesExportTable(rows) {
    let tempContainer = document.getElementById('tempFeesExportTableContainer');
    if (!tempContainer) {
        tempContainer = document.createElement('div');
        tempContainer.id = 'tempFeesExportTableContainer';
        tempContainer.style.display = 'none';
        document.body.appendChild(tempContainer);
    }

    let tempTable = document.getElementById('tempFeesExportTable');
    if (!tempTable) {
        tempTable = document.createElement('table');
        tempTable.id = 'tempFeesExportTable';
        tempContainer.appendChild(tempTable);
    }

    const tableHTML = `
        <thead>
            <tr>
                <th>Reg No</th>
                <th>Student Name</th>
                <th>Mobile</th>
                <th>Total Fees</th>
                <th>Total Paid</th>
                <th>Fees Due</th>
                <th>Due Date</th>
                <th>Fees Refund</th>
                <th>Status</th>
                <th>Course</th>
                <th>Admission Date</th>
            </tr>
        </thead>
        <tbody>
            ${rows.map(r => {
                const dueAmt = r.feesDue != null ? Number(r.feesDue) : 0;
                const isClearRow = (r.status || '').toString().trim().toLowerCase() === 'clear' || dueAmt <= 0.01;
                const exportDueDate = isClearRow ? '-' : (r.nextDueDate || r.dueDate || '-');
                return `
                <tr>
                    <td>${r.registrationNumber || '-'}</td>
                    <td>${r.studentName || '-'}</td>
                    <td>${r.mobile || '-'}</td>
                    <td>${r.totalFees != null ? r.totalFees : 0}</td>
                    <td>${r.totalPaid != null ? r.totalPaid : 0}</td>
                    <td>${dueAmt}</td>
                    <td>${exportDueDate}</td>
                    <td>${r.feesRefund != null ? r.feesRefund : 0}</td>
                    <td>${r.status || 'Pending'}</td>
                    <td>${r.course || '-'}</td>
                    <td>${r.admissionDate || '-'}</td>
                </tr>
            `;
            }).join('')}
        </tbody>
    `;

    tempTable.innerHTML = tableHTML;
    return tempTable;
}

let feesExportDataTable = null;
function initFeesExportDataTable(table) {
    if (feesExportDataTable) {
        try {
            feesExportDataTable.destroy();
        } catch (e) {
            console.log('Cleaning up old export table');
        }
        feesExportDataTable = null;
    }

    feesExportDataTable = $(table).DataTable({
        dom: 'Bfrtip',
        buttons: [
            {
                extend: 'csvHtml5',
                text: 'CSV',
                title: 'Fees_Manager_Export',
                filename: `Fees_Manager_${new Date().toISOString().split('T')[0]}`
            },
            {
                extend: 'excelHtml5',
                text: 'Excel',
                title: 'Fees Manager Export',
                filename: `Fees_Manager_${new Date().toISOString().split('T')[0]}`
            },
            {
                extend: 'pdfHtml5',
                text: 'PDF',
                title: 'TechnoKraft Training & Solutions - Fees Manager Report',
                filename: `Fees_Manager_${new Date().toISOString().split('T')[0]}`,
                orientation: 'landscape',
                pageSize: 'A3',
                customize: function (doc) {
                    doc.content.splice(0, 0, {
                        text: 'TechnoKraft Training & Solutions',
                        style: 'header',
                        alignment: 'center',
                        fontSize: 18,
                        bold: true,
                        margin: [0, 0, 0, 10]
                    });

                    doc.content.splice(1, 0, {
                        text: 'Fees Manager Report',
                        style: 'subheader',
                        alignment: 'center',
                        fontSize: 14,
                        margin: [0, 0, 0, 5]
                    });

                    doc.content.splice(2, 0, {
                        text: `Generated on: ${new Date().toLocaleString()}`,
                        alignment: 'right',
                        fontSize: 10,
                        margin: [0, 0, 0, 15]
                    });

                    doc.styles.tableHeader = {
                        bold: true,
                        fontSize: 11,
                        color: 'white',
                        fillColor: '#4f46e5',
                        alignment: 'center'
                    };

                    doc.defaultStyle.fontSize = 9;
                }
            },
            'copy',
            'print'
        ],
        paging: false,
        searching: false,
        ordering: false,
        info: false,
        autoWidth: false
    });

    return feesExportDataTable;
}

window.exportFeesToCSV = async function () {
    try {
        const rows = await fetchAllFeesForExport();
        if (!rows) return;
        const table = buildFeesExportTable(rows);
        const dt = initFeesExportDataTable(table);
        dt.button('.buttons-csv').trigger();
        showSuccess('CSV exported successfully!');
    } catch (error) {
        console.error('CSV export error:', error);
        showError('Failed to export CSV');
    }
};

window.exportFeesToExcel = async function () {
    try {
        const rows = await fetchAllFeesForExport();
        if (!rows) return;
        const table = buildFeesExportTable(rows);
        const dt = initFeesExportDataTable(table);
        dt.button('.buttons-excel').trigger();
        showSuccess('Excel exported successfully!');
    } catch (error) {
        console.error('Excel export error:', error);
        showError('Failed to export Excel');
    }
};

window.exportFeesToPDF = async function () {
    try {
        const rows = await fetchAllFeesForExport();
        if (!rows) return;
        const table = buildFeesExportTable(rows);
        const dt = initFeesExportDataTable(table);
        dt.button('.buttons-pdf').trigger();
        showSuccess('PDF exported successfully!');
    } catch (error) {
        console.error('PDF export error:', error);
        showError('Failed to export PDF');
    }
};

window.copyFeesTableData = async function () {
    try {
        const rows = await fetchAllFeesForExport();
        if (!rows) return;
        const table = buildFeesExportTable(rows);
        const dt = initFeesExportDataTable(table);
        dt.button('.buttons-copy').trigger();
        showSuccess('Data copied to clipboard!');
    } catch (error) {
        console.error('Copy error:', error);
        showError('Failed to copy data');
    }
};

window.printFeesTable = async function () {
    try {
        const rows = await fetchAllFeesForExport();
        if (!rows) return;
        const table = buildFeesExportTable(rows);
        const dt = initFeesExportDataTable(table);
        dt.button('.buttons-print').trigger();
    } catch (error) {
        console.error('Print error:', error);
        showError('Failed to print');
    }
};

// Aliases matching standard naming
window.exportToCSV = window.exportFeesToCSV;
window.exportToExcel = window.exportFeesToExcel;
window.exportToPDF = window.exportFeesToPDF;
window.copyTableData = window.copyFeesTableData;
window.printTable = window.printFeesTable;

function formatDateTime(dateTimeString) {
    if (!dateTimeString) return 'N/A';
    const normalized = dateTimeString.replace(' ', 'T');
    const date = new Date(normalized);
    if (isNaN(date)) return dateTimeString;
    return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
    });
}

window.toggleExportFeesDropdown = function (event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const menu = document.getElementById('exportFeesDropdownMenu') || document.querySelector('#btnExportFees + .dropdown-menu');
    const btn = document.getElementById('btnExportFees');
    if (!menu) return;

    const isShown = menu.classList.contains('show');

    // Close all other open dropdowns first
    document.querySelectorAll('.dropdown-menu.show').forEach(m => {
        if (m !== menu) m.classList.remove('show');
    });

    if (!isShown) {
        menu.classList.add('show');
        if (btn) btn.setAttribute('aria-expanded', 'true');
    } else {
        menu.classList.remove('show');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }
};

function initExportDropdown() {
    const exportBtn = document.getElementById('btnExportFees');
    const exportMenu = document.getElementById('exportFeesDropdownMenu') || document.querySelector('#btnExportFees + .dropdown-menu');

    if (exportBtn && exportMenu) {
        exportBtn.onclick = function (e) {
            window.toggleExportFeesDropdown(e);
        };

        // Close when clicking outside
        document.addEventListener('click', function (e) {
            if (!exportBtn.contains(e.target) && !exportMenu.contains(e.target)) {
                exportMenu.classList.remove('show');
                exportBtn.setAttribute('aria-expanded', 'false');
            }
        });

        // Close menu when an option is clicked
        exportMenu.addEventListener('click', function (e) {
            if (e.target.closest('.dropdown-item')) {
                exportMenu.classList.remove('show');
                exportBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }
}

// Initialise immediately if DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExportDropdown);
} else {
    initExportDropdown();
}