import { Controller, Post, Get, Param, Body, Res } from '@nestjs/common';
import { Response } from 'express';
import * as path from 'path';
import { ToolsService } from './tools.service';
import { DataService } from '../data/data.service';
import { ToolError } from '../common/errors';
import { toolDefinitions } from './tool-definitions';

@Controller()
export class ToolsController {
  constructor(private readonly tools: ToolsService, private readonly data: DataService) {}

  @Get('/health')
  health(): any {
  return {
    ok: true,
    data: {
      status: 'up',
      timestamp: new Date().toISOString(),
    },
   };
  }

  @Get('/')
  publicIndex(@Res() res: Response): void {
    res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
  }

  @Get('/tools')
  listTools(): any[] {
    return toolDefinitions;
  }

  @Post('/tools/:tool_name')
  callTool(@Param('tool_name') name: string, @Body() body: any, @Res({ passthrough: false }) res: Response): void {
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new ToolError('invalid_request', 'Request body must be a JSON object');
      }
      const data = this.tools.dispatch(name, body.caller_id, body.role, body.args);
      res.status(200).json({ ok: true, data });
    } catch (error) {
      const toolError = error instanceof ToolError
        ? error
        : new ToolError('invalid_request', 'Invalid request');
      res.status(200).json({ ok: false, error: { code: toolError.code, message: toolError.message } });
    }
  }

  @Post('/reset')
  reset(): any {
    this.data.reset();
    this.tools.reset();
    return { ok: true, data: { reset: true } };
  }
}
