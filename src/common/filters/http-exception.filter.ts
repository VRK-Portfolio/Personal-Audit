import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import { Response } from "express";
import { errorResponse, ErrorResponse } from "../response/api-response.js";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
    catch(exception: unknown, host: ArgumentsHost) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse<Response>();
        console.log(exception);
        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            const body = exception.getResponse();

            if (typeof body === "object" && body !== null && "success" in body) {
                return response.status(status).json(body as ErrorResponse);
            }

            const message = typeof body === "string" ? body : (body as { message?: string }).message || "An error occurred";

            return response.status(status).json(errorResponse(message));
        }

        return response.status(500).json(errorResponse("Internal server error"));
     }
}