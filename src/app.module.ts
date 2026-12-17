import { Module } from '@nestjs/common';
import { ToolsController } from './tools/tools.controller';
import { ToolsService } from './tools/tools.service';
import { DataService } from './data/data.service';
import { AuthzService } from './authz/authz.service';

@Module({
  controllers: [ToolsController],
  providers: [DataService, AuthzService, ToolsService]
})
export class AppModule {}
