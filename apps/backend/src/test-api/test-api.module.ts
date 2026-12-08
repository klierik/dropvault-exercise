import { Module } from '@nestjs/common';
import { SweeperModule } from '../sweeper/sweeper.module.js';
import { TestApiController } from './test-api.controller.js';
import { TestApiService } from './test-api.service.js';

/** Imported only when CLOCK_MODE=controllable (app.module.ts), or by bootTestApp({ testApi: true }). */
@Module({
  imports: [SweeperModule],
  controllers: [TestApiController],
  providers: [TestApiService],
})
export class TestApiModule {}
