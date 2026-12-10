import { patterns } from '../../src/core/forms.js';

describe('form validation patterns', () => {
  it('validates emails', () => {
    expect(patterns.email.test('a.b@example.co')).toBe(true);
    expect(patterns.email.test('nope@')).toBe(false);
  });

  it('validates urls', () => {
    for (const ok of ['example.com', 'https://sub.example.org/path?q=1', 'http://localhost.dev:8080/x']) {
      expect(patterns.url.test(ok)).toBe(true);
    }
    for (const bad of ['not a url', 'http://', 'ftp//x']) {
      expect(patterns.url.test(bad)).toBe(false);
    }
  });

  it('url pattern does not backtrack catastrophically', () => {
    const evil = 'a.bc' + '/'.repeat(5000) + ' ';
    const start = Date.now();
    patterns.url.test(evil);
    expect(Date.now() - start).toBeLessThan(200);
  });

  it('accepts strong passwords with symbols and rejects weak ones', () => {
    expect(patterns.password.test('Abcdef1!')).toBe(true);
    expect(patterns.password.test('Abcdefg1')).toBe(true);
    expect(patterns.password.test('abcdefg1')).toBe(false);
    expect(patterns.password.test('Ab1!')).toBe(false);
  });
});
