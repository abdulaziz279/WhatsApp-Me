import type { DeviceContact } from '../types';

export const GOOGLE_CONTACTS_SCOPES = [
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
] as const;

interface PeoplePerson {
  resourceName?: string;
  names?: Array<{ displayName?: string }>;
  phoneNumbers?: Array<{ value?: string; canonicalForm?: string }>;
  emailAddresses?: Array<{ value?: string }>;
  photos?: Array<{ url?: string }>;
}

export interface RawGoogleContact {
  name: string;
  phone?: string;
  email?: string;
  altPhones?: string[];
  altEmails?: string[];
  source: 'google' | 'gmail';
}

function personToContact(p: PeoplePerson, source: 'google' | 'gmail'): RawGoogleContact[] {
  const displayName = p.names?.[0]?.displayName?.trim();
  const phones = Array.from(
    new Set(
      (p.phoneNumbers || [])
        .map((ph) => ph.canonicalForm?.trim() || ph.value?.trim() || '')
        .filter(Boolean)
    )
  );
  const emails = Array.from(
    new Set(
      (p.emailAddresses || [])
        .map((em) => em.value?.trim() || '')
        .filter(Boolean)
    )
  );

  if (phones.length === 0 && emails.length === 0) return [];

  const primaryPhone = phones[0];
  const primaryEmail = emails[0];
  const name = displayName || primaryPhone || primaryEmail || 'Contact';

  return [
    {
      name,
      phone: primaryPhone,
      email: primaryEmail,
      altPhones: phones.slice(1),
      altEmails: emails.slice(1),
      source,
    },
  ];
}

export interface FetchGoogleContactsResult {
  contacts: RawGoogleContact[];
  googleCount: number;
  gmailOtherCount: number;
}

async function classifyPeopleApiError(res: Response): Promise<Error> {
  if (res.status === 401) {
    return new Error('AUTH_REQUIRED');
  }
  let raw = '';
  try {
    const body = (await res.json()) as {
      error?: { message?: string; status?: string; errors?: Array<{ reason?: string }> };
    };
    raw = [
      body?.error?.status || '',
      body?.error?.message || '',
      ...(body?.error?.errors || []).map((e) => e.reason || ''),
    ].join(' ');
  } catch {
    // ignore JSON parse issues
  }
  if (res.status === 403) {
    if (/SERVICE_DISABLED|accessNotConfigured|has not been used in project|is disabled/i.test(raw)) {
      return new Error('API_DISABLED');
    }
    if (/INSUFFICIENT|insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|scope/i.test(raw)) {
      return new Error('SCOPE_MISSING');
    }
    return new Error('SCOPE_MISSING');
  }
  return new Error(`Google Contacts request failed (${res.status})`);
}

export async function fetchAllGoogleAndGmailContacts(
  accessToken: string
): Promise<FetchGoogleContactsResult> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const collected: RawGoogleContact[] = [];
  let googleCount = 0;
  let gmailOtherCount = 0;

  // 1. Saved Google Contacts (people/me/connections) — up to 5,000 contacts
  let pageToken: string | undefined;
  let safety = 0;
  do {
    const params = new URLSearchParams({
      personFields: 'names,emailAddresses,phoneNumbers,photos',
      pageSize: '200',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await fetch(`https://people.googleapis.com/v1/people/me/connections?${params.toString()}`, {
      headers,
    });
    if (!res.ok) {
      throw await classifyPeopleApiError(res);
    }
    const data = (await res.json()) as { connections?: PeoplePerson[]; nextPageToken?: string };
    for (const person of data.connections || []) {
      const items = personToContact(person, 'google');
      googleCount += items.length;
      collected.push(...items);
    }
    pageToken = data.nextPageToken;
    safety += 1;
  } while (pageToken && safety < 25);

  // 2. Gmail "Other contacts" (people emailed in Gmail) — up to 5,000 contacts
  let otherToken: string | undefined;
  let otherSafety = 0;
  try {
    do {
      const params = new URLSearchParams({
        readMask: 'names,emailAddresses,phoneNumbers',
        pageSize: '200',
      });
      if (otherToken) params.set('pageToken', otherToken);
      const res = await fetch(`https://people.googleapis.com/v1/otherContacts?${params.toString()}`, {
        headers,
      });
      if (res.status === 401) {
        throw new Error('AUTH_REQUIRED');
      }
      if (!res.ok) break;
      const data = (await res.json()) as { otherContacts?: PeoplePerson[]; nextPageToken?: string };
      for (const person of data.otherContacts || []) {
        const items = personToContact(person, 'gmail');
        gmailOtherCount += items.length;
        collected.push(...items);
      }
      otherToken = data.nextPageToken;
      otherSafety += 1;
    } while (otherToken && otherSafety < 25);
  } catch (err) {
    if (err instanceof Error && err.message === 'AUTH_REQUIRED') throw err;
    // Ignore non-auth errors on optional otherContacts endpoint
  }

  return { contacts: collected, googleCount, gmailOtherCount };
}

export function buildInviteUrl(inviterUid: string, recipientHint?: string): string {
  const path = window.location.pathname;
  const cleanPath = path.endsWith('/') || /\.html?$/i.test(path) ? path : `${path}/`;
  const base = `${window.location.origin}${cleanPath}`;
  const params = new URLSearchParams({ ref: inviterUid });
  if (recipientHint) params.set('to', recipientHint);
  return `${base}#/join?${params.toString()}`;
}

export function buildInviteMessage(contact: Pick<DeviceContact, 'name' | 'phone' | 'email'>, inviterUid: string): {
  url: string;
  text: string;
} {
  const url = buildInviteUrl(inviterUid, contact.phone || contact.email);
  const text = `Hey ${contact.name || ''}! Join me on WhatsApp Me to chat, send voice notes, files, statuses, and make audio/video calls. Create your account here: ${url}`.replace(/\s+/g, ' ');
  return { url, text };
}
