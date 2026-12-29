export interface CountryCode {
  code: string;
  name: string;
  iso: string;
  flag: string;
}

export const COUNTRY_CODES: CountryCode[] = [
  { code: '+233', name: 'Ghana', iso: 'GH', flag: '🇬🇭' },
  { code: '+234', name: 'Nigeria', iso: 'NG', flag: '🇳🇬' },
  { code: '+1', name: 'United States', iso: 'US', flag: '🇺🇸' },
  { code: '+44', name: 'United Kingdom', iso: 'GB', flag: '🇬🇧' },
  { code: '+1', name: 'Canada', iso: 'CA', flag: '🇨🇦' },
  { code: '+27', name: 'South Africa', iso: 'ZA', flag: '🇿🇦' },
  { code: '+254', name: 'Kenya', iso: 'KE', flag: '🇰🇪' },
  { code: '+256', name: 'Uganda', iso: 'UG', flag: '🇺🇬' },
  { code: '+255', name: 'Tanzania', iso: 'TZ', flag: '🇹🇿' },
  { code: '+250', name: 'Rwanda', iso: 'RW', flag: '🇷🇼' },
  { code: '+251', name: 'Ethiopia', iso: 'ET', flag: '🇪🇹' },
  { code: '+20', name: 'Egypt', iso: 'EG', flag: '🇪🇬' },
  { code: '+212', name: 'Morocco', iso: 'MA', flag: '🇲🇦' },
  { code: '+221', name: 'Senegal', iso: 'SN', flag: '🇸🇳' },
  { code: '+225', name: "Côte d'Ivoire", iso: 'CI', flag: '🇨🇮' },
  { code: '+237', name: 'Cameroon', iso: 'CM', flag: '🇨🇲' },
  { code: '+228', name: 'Togo', iso: 'TG', flag: '🇹🇬' },
  { code: '+229', name: 'Benin', iso: 'BJ', flag: '🇧🇯' },
  { code: '+231', name: 'Liberia', iso: 'LR', flag: '🇱🇷' },
  { code: '+232', name: 'Sierra Leone', iso: 'SL', flag: '🇸🇱' },
  { code: '+91', name: 'India', iso: 'IN', flag: '🇮🇳' },
  { code: '+92', name: 'Pakistan', iso: 'PK', flag: '🇵🇰' },
  { code: '+880', name: 'Bangladesh', iso: 'BD', flag: '🇧🇩' },
  { code: '+63', name: 'Philippines', iso: 'PH', flag: '🇵🇭' },
  { code: '+62', name: 'Indonesia', iso: 'ID', flag: '🇮🇩' },
  { code: '+60', name: 'Malaysia', iso: 'MY', flag: '🇲🇾' },
  { code: '+65', name: 'Singapore', iso: 'SG', flag: '🇸🇬' },
  { code: '+81', name: 'Japan', iso: 'JP', flag: '🇯🇵' },
  { code: '+82', name: 'South Korea', iso: 'KR', flag: '🇰🇷' },
  { code: '+86', name: 'China', iso: 'CN', flag: '🇨🇳' },
  { code: '+971', name: 'United Arab Emirates', iso: 'AE', flag: '🇦🇪' },
  { code: '+966', name: 'Saudi Arabia', iso: 'SA', flag: '🇸🇦' },
  { code: '+974', name: 'Qatar', iso: 'QA', flag: '🇶🇦' },
  { code: '+49', name: 'Germany', iso: 'DE', flag: '🇩🇪' },
  { code: '+33', name: 'France', iso: 'FR', flag: '🇫🇷' },
  { code: '+39', name: 'Italy', iso: 'IT', flag: '🇮🇹' },
  { code: '+34', name: 'Spain', iso: 'ES', flag: '🇪🇸' },
  { code: '+31', name: 'Netherlands', iso: 'NL', flag: '🇳🇱' },
  { code: '+46', name: 'Sweden', iso: 'SE', flag: '🇸🇪' },
  { code: '+47', name: 'Norway', iso: 'NO', flag: '🇳🇴' },
  { code: '+41', name: 'Switzerland', iso: 'CH', flag: '🇨🇭' },
  { code: '+353', name: 'Ireland', iso: 'IE', flag: '🇮🇪' },
  { code: '+48', name: 'Poland', iso: 'PL', flag: '🇵🇱' },
  { code: '+90', name: 'Turkey', iso: 'TR', flag: '🇹🇷' },
  { code: '+55', name: 'Brazil', iso: 'BR', flag: '🇧🇷' },
  { code: '+52', name: 'Mexico', iso: 'MX', flag: '🇲🇽' },
  { code: '+54', name: 'Argentina', iso: 'AR', flag: '🇦🇷' },
  { code: '+57', name: 'Colombia', iso: 'CO', flag: '🇨🇴' },
  { code: '+61', name: 'Australia', iso: 'AU', flag: '🇦🇺' },
  { code: '+64', name: 'New Zealand', iso: 'NZ', flag: '🇳🇿' },
];

export function buildGroupInviteUrl(inviteCode: string): string {
  const path = window.location.pathname;
  const cleanPath = path.endsWith('/') || /\.html?$/i.test(path) ? path : `${path}/`;
  return `${window.location.origin}${cleanPath}#/join-group/${encodeURIComponent(inviteCode)}`;
}
