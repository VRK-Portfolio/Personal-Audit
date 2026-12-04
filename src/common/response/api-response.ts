export interface FieldError {
    field: string;
    message: string;
}

export interface SuccessResponse<T> {
    data: T;
    message: string;
    success: true
}

export interface ErrorResponse {
    message: string;
    success: false;
    errors?: FieldError[];
}


export type ApiResponse<T> = Promise<SuccessResponse<T> | ErrorResponse>;

export function successResponse<T>(data: T, message: string): SuccessResponse<T> {
    return {
        data,
        message,
        success: true
    };
}

export function errorResponse(message: string, errors?: FieldError[]): ErrorResponse {
    return {
        message,
        success: false,
        errors
    };
}