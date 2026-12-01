// ==============================================================================
// Resonira CRM: Flexible Column Synonym Matching Engine
// Handles dirty, unpredictable Excel/CSV header variants with fuzzy fallbacks
// ==============================================================================

import Fuse from 'fuse.js';

export type TargetColumnKey =
  | 'name'
  | 'mobile'
  | 'business_name'
  | 'email'
  | 'city'
  | 'source'
  | 'status'
  | 'notes'
  | 'lead'
  | 'contacted_date'
  | 'assigned_agent';

export interface ColumnDefinition {
  key: TargetColumnKey;
  label: string;
  required: boolean;
  synonyms: string[];
}

export const TARGET_COLUMNS: ColumnDefinition[] = [
  {
    key: 'name',
    label: 'Name',
    required: true,
    synonyms: [
      'name',
      'full name',
      'customer name',
      'contact name',
      'client name',
      'lead name',
      'person name',
      'contact',
      'caller',
      'first name',
      'customer',
      'prospect',
    ],
  },
  {
    key: 'business_name',
    label: 'Type of business',
    required: false,
    synonyms: [
      'type of business',
      'business type',
      'type_of_business',
      'nature of business',
      'business',
      'business name',
      'company',
      'company name',
      'firm',
      'firm name',
      'organization',
      'enterprise',
      'shop name',
      'outlet',
      'store name',
      'account name',
      'corporate',
      'trade name',
    ],
  },
  {
    key: 'mobile',
    label: 'Contact no',
    required: true,
    synonyms: [
      'contact no',
      'contact no.',
      'contact number',
      'contact_no',
      'mobile',
      'mobile number',
      'phone',
      'phone number',
      'tel',
      'telephone',
      'cell',
      'cellular',
      'ph no',
      'ph_no',
      'ph no.',
      'mob no',
      'mob no.',
      'mob',
      'mobile_no',
      'primary phone',
      'whatsapp',
      'whatsapp number',
      'caller id',
    ],
  },
  {
    key: 'contacted_date',
    label: 'Contacted Date',
    required: false,
    synonyms: [
      'contacted date',
      'contacted_date',
      'contact date',
      'called date',
      'call date',
      'last contacted',
      'date',
    ],
  },
  {
    key: 'status',
    label: 'Status',
    required: false,
    synonyms: [
      'status',
      'call status',
      'stage',
      'lead status',
      'pipeline stage',
      'state',
      'condition',
      'disposition',
    ],
  },
  {
    key: 'lead',
    label: 'Lead',
    required: false,
    synonyms: [
      'lead',
      'lead temperature',
      'lead type',
      'lead priority',
      'temperature',
      'priority',
      'interest level',
      'category',
    ],
  },
  {
    key: 'notes',
    label: 'Remarks',
    required: false,
    synonyms: [
      'remarks',
      'remark',
      'notes',
      'note',
      'comments',
      'comment',
      'requirement',
      'description',
      'details',
      'extra',
      'query',
    ],
  },
  {
    key: 'email',
    label: 'Email Address',
    required: false,
    synonyms: [
      'email',
      'e-mail',
      'mail',
      'email address',
      'e-mail address',
      'contact email',
      'work email',
    ],
  },
  {
    key: 'city',
    label: 'City / Location',
    required: false,
    synonyms: [
      'city',
      'location',
      'town',
      'metro',
      'district',
      'place',
      'region',
      'state',
      'address',
    ],
  },
  {
    key: 'source',
    label: 'Lead Source',
    required: false,
    synonyms: [
      'source',
      'lead source',
      'channel',
      'origin',
      'campaign',
      'ad source',
      'referral',
      'medium',
    ],
  },
];

/**
 * Normalizes a header string for exact and fuzzy matching:
 * Lowercases, strips punctuation, normalizes spaces and underscores.
 */
export function normalizeHeader(header: string): string {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Automatically maps a list of raw table headers to our target CRM columns.
 * 1. Checks for direct normalized synonym match.
 * 2. Uses Fuse.js fuzzy string distance matching with 0.3 threshold.
 */
export function autoMapHeaders(rawHeaders: string[]): Record<string, TargetColumnKey | null> {
  const mapping: Record<string, TargetColumnKey | null> = {};
  const matchedTargetKeys = new Set<TargetColumnKey>();

  // Pass 1: Exact synonym match
  for (const raw of rawHeaders) {
    const norm = normalizeHeader(raw);
    for (const target of TARGET_COLUMNS) {
      if (matchedTargetKeys.has(target.key)) continue;

      const isExactMatch = target.synonyms.some((syn) => {
        const normSyn = normalizeHeader(syn);
        return norm === normSyn || norm.startsWith(normSyn + ' ') || norm.endsWith(' ' + normSyn);
      });

      if (isExactMatch) {
        mapping[raw] = target.key;
        matchedTargetKeys.add(target.key);
        break;
      }
    }
  }

  // Pass 2: Fuzzy match for remaining unmatched raw headers
  const unmatchedRaw = rawHeaders.filter((h) => !mapping[h]);
  const remainingTargets = TARGET_COLUMNS.filter((t) => !matchedTargetKeys.has(t.key));

  if (unmatchedRaw.length > 0 && remainingTargets.length > 0) {
    // Build search items list
    const fuseItems = remainingTargets.flatMap((target) =>
      target.synonyms.map((syn) => ({
        targetKey: target.key,
        synonym: syn,
      }))
    );

    const fuse = new Fuse(fuseItems, {
      keys: ['synonym'],
      threshold: 0.35,
      includeScore: true,
    });

    for (const raw of unmatchedRaw) {
      const norm = normalizeHeader(raw);
      const results = fuse.search(norm);
      if (results.length > 0) {
        const best = results[0].item.targetKey;
        if (!matchedTargetKeys.has(best)) {
          mapping[raw] = best;
          matchedTargetKeys.add(best);
        }
      } else {
        mapping[raw] = null;
      }
    }
  }

  // Set any still unassigned headers to null
  for (const raw of rawHeaders) {
    if (mapping[raw] === undefined) {
      mapping[raw] = null;
    }
  }

  return mapping;
}
