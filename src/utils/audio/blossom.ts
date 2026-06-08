/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Robust health check for any Blossom URL
export async function verifyBlossomUrl(url: string, signal?: AbortSignal): Promise<boolean> {
  try {
    // CRITICAL: Use First-Byte Verification (Range: bytes=0-0)
    // HEAD requests are often faked by edge caches. A Range-GET forces the backend to find the file.
    const res = await fetch(url, { 
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'manual',
      headers: {
        'Range': 'bytes=0-0'
      },
      signal
    });
    
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isHtml = contentType.includes('text/html');

    // 206 = Partial Content (returned for Range requests)
    // 200 = Full Content (returned if server doesn't support Range but sends file)
    if (res.status === 206 || res.status === 200) {
      if (isHtml) {
        console.warn(`Health check REJECTED "Friendly 404" (HTML) for: ${url}`);
        return false;
      }
      return true;
    }

    if (res.status >= 300 && res.status < 400) {
      console.warn(`Health check REJECTED redirect [${res.status}] for: ${url}`);
      return false;
    }

    console.warn(`Health check FAILED [${res.status}] for: ${url}`);
    return false;
  } catch (e) {
    // Network errors or CORS failures
    return false;
  }
}
