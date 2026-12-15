export interface CustomerNameParts {
  surname: string;
  firstName: string;
}

const NAME_PART_PATTERN = /^[^,\s][^,]*$/;

export function formatCustomerFullName(surname: string, firstName: string): string {
  const cleanSurname = surname.trim().replace(/\s+/g, ' ');
  const cleanFirstName = firstName.trim().replace(/\s+/g, ' ');
  if (!cleanSurname || !cleanFirstName) return '';
  return `${cleanSurname}, ${cleanFirstName}`;
}

export function splitCustomerFullName(fullName: string | null | undefined): CustomerNameParts {
  const raw = (fullName ?? '').trim();
  if (!raw) return { surname: '', firstName: '' };
  if (raw.includes(',')) {
    const [surnamePart, ...rest] = raw.split(',');
    return {
      surname: surnamePart.trim(),
      firstName: rest.join(' ').trim(),
    };
  }
  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) {
    return { surname: '', firstName: tokens[0] };
  }
  return {
    firstName: tokens.slice(0, -1).join(' '),
    surname: tokens[tokens.length - 1],
  };
}

export function validateCustomerNameParts(surname: string, firstName: string): string | null {
  const cleanFirst = firstName.trim();
  const cleanSurname = surname.trim();
  if (!cleanFirst) return 'Please enter your first name.';
  if (!cleanSurname) return 'Please enter your surname.';
  if (cleanFirst.includes(',') || cleanSurname.includes(',')) {
    return 'First name and surname cannot contain commas.';
  }
  if (!NAME_PART_PATTERN.test(cleanFirst) || !NAME_PART_PATTERN.test(cleanSurname)) {
    return 'Please enter valid first name and surname values.';
  }
  return null;
}
