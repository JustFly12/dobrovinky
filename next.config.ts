import type { NextConfig } from 'next';

const prefixedPreview = process.env.DOBROVINKY_PREFIX_PREVIEW === '1';
const basePath = prefixedPreview ? '/dobrovinky' : '';

const config: NextConfig = {
  basePath,
  ...((prefixedPreview || process.env.DOBROVINKY_STANDALONE === '1') && { output: 'standalone' }),
  env: { DOBROVINKY_BUILD_BASE_PATH: basePath },
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  images: { unoptimized: true },
  skipTrailingSlashRedirect: true,
  async headers() {
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] }];
  },
};
export default config;
