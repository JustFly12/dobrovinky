import { expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '../proxy';

it('allows anonymous page and image requests without a password or cookie', async () => {
  for (const path of ['/', '/clanek/demo-02', '/demo-images/example.webp']) {
    const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  }
});
