import { Controller, Get, Header } from '@nestjs/common';
import { Public } from './auth/roles.decorator.js';

/** DropVault droplet on slate: tells the API tab apart from the shop (violet) and the payment mock (green). */
const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#334155"/>' +
  '<path d="M16 5s-8 9-8 14a8 8 0 0 0 16 0c0-5-8-14-8-14z" fill="#fff"/></svg>';

// Browsers ask for /favicon.ico when someone opens the API directly; answer with an SVG instead of a 404.
@Public()
@Controller()
export class FaviconController {
  @Get('favicon.ico')
  @Header('Content-Type', 'image/svg+xml')
  @Header('Cache-Control', 'public, max-age=86400')
  favicon(): string {
    return FAVICON_SVG;
  }
}
