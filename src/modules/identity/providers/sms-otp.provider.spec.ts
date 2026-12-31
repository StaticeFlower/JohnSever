import { Logger } from '@nestjs/common';
import { ConsoleMockSmsProvider } from './sms-otp.provider.js';

describe('ConsoleMockSmsProvider', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('logs OTP and refCode to server console outside production', async () => {
    process.env.NODE_ENV = 'development';
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});

    const provider = new ConsoleMockSmsProvider();
    await provider.sendOtp({
      phoneNumber: '+66812345678',
      otpCode: '482910',
      refCode: 'JH42',
      expiresInSeconds: 300,
    });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const message = String(logSpy.mock.calls[0]?.[0] ?? '');
    expect(message).toContain('+66812345678');
    expect(message).toContain('Ref=JH42');
    expect(message).toContain('OTP=482910');
  });

  it('masks OTP in production mode', async () => {
    process.env.NODE_ENV = 'production';
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

    const provider = new ConsoleMockSmsProvider();
    await provider.sendOtp({
      phoneNumber: '+66812345678',
      otpCode: '482910',
      refCode: 'JH42',
      expiresInSeconds: 300,
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const message = String(warnSpy.mock.calls[0]?.[0] ?? '');
    expect(message).not.toContain('482910');
    expect(message).toContain('OTP=******');
  });
});
