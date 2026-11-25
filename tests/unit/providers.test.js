import { describe, expect, it } from 'vitest';
import {
  buildGeminiRequestBody,
  buildIprogSmsPayload,
  buildResendEmailPayload,
  CHATBOT_FALLBACK_REPLY,
  normalizePhPhoneNumber,
  shouldSendSmsForEvent,
} from '../../supabase/functions/_shared/providers.ts';

describe('External notification and LLM provider helpers', () => {
  it('enables selective SMS only for rescheduled, cancelled, and ready_for_pickup', () => {
    expect(shouldSendSmsForEvent('rescheduled')).toBe(true);
    expect(shouldSendSmsForEvent('cancelled')).toBe(true);
    expect(shouldSendSmsForEvent('ready_for_pickup')).toBe(true);

    expect(shouldSendSmsForEvent('confirmed')).toBe(false);
    expect(shouldSendSmsForEvent('reminder')).toBe(false);
    expect(shouldSendSmsForEvent('payment_recorded')).toBe(false);
    expect(shouldSendSmsForEvent('no_show')).toBe(false);
    expect(shouldSendSmsForEvent('completed')).toBe(false);
  });

  it('normalizes Philippine mobile numbers cleanly', () => {
    expect(normalizePhPhoneNumber('09171234567')).toBe('09171234567');
    expect(normalizePhPhoneNumber('+63 917-123-4567')).toBe('09171234567');
    expect(normalizePhPhoneNumber('639171234567')).toBe('09171234567');
    expect(normalizePhPhoneNumber('   ')).toBeNull();
    expect(normalizePhPhoneNumber(null)).toBeNull();
  });

  it('builds Resend transactional email payloads with escaped HTML and booking code subject', () => {
    const payload = buildResendEmailPayload({
      from: 'SukiWash <noreply@sukiwash.local>',
      to: 'customer@sukiwash.test',
      notificationType: 'receipt',
      eventType: 'payment_recorded',
      message: 'Receipt <RCP-1> & PHP 500.00',
      bookingCode: 'SW-2026-4819',
    });

    expect(payload.from).toBe('SukiWash <noreply@sukiwash.local>');
    expect(payload.to).toEqual(['customer@sukiwash.test']);
    expect(payload.subject).toBe('SukiWash Payment Receipt (SW-2026-4819)');
    expect(payload.text).toBe('Receipt <RCP-1> & PHP 500.00');
    expect(payload.html).toBe('<p>Receipt &lt;RCP-1&gt; &amp; PHP 500.00</p>');
  });

  it('builds iProg SMS Philippines payloads with optional provider and 320-char cap', () => {
    const payload = buildIprogSmsPayload({
      apiToken: 'tok-123',
      phoneNumber: '09171234567',
      message: 'A'.repeat(400),
      smsProvider: '1',
    });

    expect(payload.api_token).toBe('tok-123');
    expect(payload.phone_number).toBe('09171234567');
    expect(payload.message).toHaveLength(320);
    expect(payload.sms_provider).toBe(1);
  });

  it('builds read-only Gemini prompt payload grounded on live shop and customer context', () => {
    const req = buildGeminiRequestBody({
      question: 'How much is Full Wash for SUV?',
      catalogContext: { services: [{ name: 'Full Wash & Vacuum', rates: [{ vehicle_type: 'SUV', price_php: 450 }] }] },
      customerContext: { bookings: [] },
    });

    const sysText = req.systemInstruction.parts[0].text;
    const userText = req.contents[0].parts[0].text;
    expect(sysText).toContain('strictly read-only');
    expect(sysText).toContain('NEVER claim to create, reschedule, cancel');
    expect(userText).toContain('Full Wash & Vacuum');
    expect(userText).toContain('How much is Full Wash for SUV?');
    expect(CHATBOT_FALLBACK_REPLY).toContain('/catalog');
    expect(CHATBOT_FALLBACK_REPLY).toContain('/bookings');
  });
});
