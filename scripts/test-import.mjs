// ==============================================================================
// Resonira CRM: Automated Unit Test Suite for Import Engine & Phone Normalizer
// ==============================================================================

import { autoMapHeaders, normalizeHeader, TARGET_COLUMNS } from '../lib/import/columnSynonyms.js';
import { cleanPhoneNumber, cleanSinglePhone } from '../lib/import/phoneCleaner.js';
import { validateSheetRows } from '../lib/import/importEngine.js';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

console.log('\n======================================================');
console.log('🧪 RUNNING IMPORT ENGINE & PHONE CLEANER TEST SUITE');
console.log('======================================================\n');

// ----------------------------------------------------
// TEST GROUP 1: Phone Normalizer (+91 E.164, Leading 0, Scientific, Multi-number)
// ----------------------------------------------------
console.log('1. Testing Phone Number Cleaner & Sanitizer:');

// Test 1.1: Standard 10-digit Indian mobile
const t1 = cleanPhoneNumber('9154289324');
assert(t1.isValid && t1.primaryPhone === '+919154289324', 'Standard 10-digit mobile -> +919154289324');

// Test 1.2: Leading zero (e.g. 09154289324)
const t2 = cleanPhoneNumber('09154289324');
assert(t2.isValid && t2.primaryPhone === '+919154289324', 'Leading zero stripped -> +919154289324');

// Test 1.3: Leading 91 without plus (e.g. 919154289324)
const t3 = cleanPhoneNumber('919154289324');
assert(t3.isValid && t3.primaryPhone === '+919154289324', 'Leading 91 without plus normalized -> +919154289324');

// Test 1.4: Formatted with spaces, dashes, brackets
const t4 = cleanPhoneNumber('+91 (915) 428-9324');
assert(t4.isValid && t4.primaryPhone === '+919154289324', 'Special characters stripped -> +919154289324');

// Test 1.5: Excel scientific notation (e.g. 9.154289324E+09)
const t5 = cleanPhoneNumber('9.154289324E+09');
assert(t5.isValid && t5.primaryPhone === '+919154289324', 'Scientific notation (9.154289324E+09) expanded -> +919154289324');

// Test 1.6: Multiple numbers separated by slash
const t6 = cleanPhoneNumber('9154289324 / 9820012345');
assert(
  t6.isValid &&
  t6.primaryPhone === '+919154289324' &&
  t6.secondaryPhone === '+919820012345',
  'Slash-delimited numbers split into primary & secondary'
);

// Test 1.7: Invalid short number
const t7 = cleanPhoneNumber('12345');
assert(!t7.isValid, 'Short invalid number (12345) correctly marked invalid');

// Test 1.8: Number starting with invalid prefix (e.g. 2154289324)
const t8 = cleanPhoneNumber('2154289324');
assert(!t8.isValid, 'Invalid Indian mobile prefix (starts with 2) marked invalid');

// ----------------------------------------------------
// TEST GROUP 2: Header Synonym & Fuzzy Auto-mapping
// ----------------------------------------------------
console.log('\n2. Testing Header Synonym & Fuzzy Matching:');

const testHeaders = [
  'Cust Name',
  'Company',
  'Ph Number',
  'E-Mail ID',
  'Town',
  'Lead Origin',
  'Stage',
  'Query Notes',
];

const mapped = autoMapHeaders(testHeaders);
assert(mapped['Cust Name'] === 'name', '"Cust Name" fuzzy-mapped to "name"');
assert(mapped['Company'] === 'business_name', '"Company" mapped to "business_name"');
assert(mapped['Ph Number'] === 'mobile', '"Ph Number" mapped to "mobile"');
assert(mapped['E-Mail ID'] === 'email', '"E-Mail ID" mapped to "email"');
assert(mapped['Town'] === 'city', '"Town" mapped to "city"');
assert(mapped['Lead Origin'] === 'source', '"Lead Origin" mapped to "source"');
assert(mapped['Stage'] === 'status', '"Stage" mapped to "status"');
assert(mapped['Query Notes'] === 'notes', '"Query Notes" mapped to "notes"');

// ----------------------------------------------------
// TEST GROUP 3: Sheet Row Validation & Duplicate Detection
// ----------------------------------------------------
console.log('\n3. Testing Sheet Validation & Duplicate Detection:');

const sampleRows = [
  { 'Cust Name': 'Amit Shah', 'Company': 'Shah Enterprises', 'Ph Number': '9820098200', 'Town': 'Ahmedabad' },
  { 'Cust Name': 'Rohit Jain', 'Company': 'Jain Textiles', 'Ph Number': '9820098200', 'Town': 'Surat' }, // Duplicate in file
  { 'Cust Name': '', 'Company': 'No Name Corp', 'Ph Number': '9821198211', 'Town': 'Mumbai' }, // Missing name
  { 'Cust Name': 'Rajesh Gupta', 'Company': 'Gupta Steels', 'Ph Number': '9154289324', 'Town': 'Delhi' }, // Duplicate in DB
];

const existingDbPhones = new Set(['+919154289324']);
const validation = validateSheetRows(sampleRows, mapped, existingDbPhones);

assert(validation.validatedRows.length === 4, 'Validated all 4 rows');
assert(validation.totalValid === 3, 'Found 3 valid rows (including duplicates marked as warnings)');
assert(validation.totalErrors === 1, 'Found 1 row with error (missing customer name)');
assert(validation.totalDuplicates === 2, 'Accurately detected 2 duplicates (1 file repeat, 1 DB duplicate)');

console.log('\n======================================================');
console.log(`TEST RESULTS: ${passed} PASSED | ${failed} FAILED`);
console.log('======================================================\n');

if (failed > 0) {
  process.exit(1);
}
