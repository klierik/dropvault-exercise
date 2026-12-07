# NestJS backend conventions: code examples

Examples for the rules in [SKILL.md](SKILL.md). The rules win if the two ever disagree.

## Example: an admin endpoint

```ts
// packages/contracts/src/admin.ts — the schema is the contract; the frontend imports it too
export const ExtendOfferRequest = z.object({ minutes: z.number().int().min(1) });
export type ExtendOfferRequest = z.infer<typeof ExtendOfferRequest>;

// apps/backend/src/admin/admin-offers.controller.ts
@Controller('admin/offers')
@Roles('admin')                                   // JwtGuard is global; RolesGuard enforces this → 403 for players
export class AdminOffersController {
  constructor(private readonly admin: AdminService) {}

  @Post(':id/extend')
  extend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(ExtendOfferRequest)) body: ExtendOfferRequest,   // invalid → 400 VALIDATION
  ): Promise<AdminOfferView> {
    return this.admin.extend(id, body.minutes);
  }
}

// apps/backend/src/admin/admin.service.ts
async extend(id: string, minutes: number): Promise<AdminOfferView> {
  if (minutes > env.MAX_EXTEND_MINUTES) throw new DomainError('VALIDATION', 400, `max ${env.MAX_EXTEND_MINUTES} minutes`);
  const now = this.clock.now();                   // never Date.now() / new Date() / SQL now()
  const row = await this.offers.extendIfNotEnded(id, minutes, now);   // one UPDATE … WHERE ends_at > $now
  if (row) return row;
  throw await this.offers.exists(id)              // diagnostic read AFTER the write failed; decides nothing
    ? new DomainError('ENDED', 409)
    : new DomainError('NOT_FOUND', 404);
}
```
