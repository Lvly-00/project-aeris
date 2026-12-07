export interface Contact {
  id: number;
  name: string;
  phone_number: string;
  category?: string;
  incident_type: string | null;
  is_active: boolean;
  created_at: string;
}

export const PHONE_PATTERN = /^\d+$/;
export const CONTACT_NUMBER_MAX = 11;

export const CONTACT_CATEGORIES = [
  { value: 'BFP', label: 'BFP' },
  { value: 'NDRRMC', label: 'NDRRMC' },
  { value: 'PNP', label: 'PNP' },
] as const;
