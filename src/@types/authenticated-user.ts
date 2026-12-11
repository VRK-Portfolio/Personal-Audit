import type { Request } from "express";

export type AuthenticatedUser = Request & {
    userId: string;
    email: string;
}