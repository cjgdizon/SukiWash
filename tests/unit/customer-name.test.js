import { describe, expect, it } from 'vitest';
import {
  formatCustomerFullName,
  splitCustomerFullName,
  validateCustomerNameParts,
} from '../../web/src/lib/customer-name.ts';

describe('customer-name helpers', () => {
  it('formats surname and first name into DB Surname, First Name format', () => {
    expect(formatCustomerFullName('Santos', 'Maria')).toBe('Santos, Maria');
    expect(formatCustomerFullName('  Dela   Cruz ', ' Juan  Carlos ')).toBe(
      'Dela Cruz, Juan Carlos',
    );
  });

  it('splits both comma-formatted and legacy space-formatted names', () => {
    expect(splitCustomerFullName('Santos, Maria')).toEqual({
      surname: 'Santos',
      firstName: 'Maria',
    });
    expect(splitCustomerFullName('Maria Clara Santos')).toEqual({
      surname: 'Santos',
      firstName: 'Maria Clara',
    });
  });

  it('rejects empty or comma-containing name parts', () => {
    expect(validateCustomerNameParts('Santos', '')).toBeTruthy();
    expect(validateCustomerNameParts('', 'Maria')).toBeTruthy();
    expect(validateCustomerNameParts('Santos, Jr', 'Maria')).toBeTruthy();
    expect(validateCustomerNameParts('Santos', 'Maria')).toBeNull();
  });
});
