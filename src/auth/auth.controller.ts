import { Post, Body, Controller, Res, UseGuards, Req, HttpCode, HttpStatus, UnauthorizedException } from "@nestjs/common";
import type { Response, Request } from "express";
import { AuthService } from "./auth.service.js";
import { LoginDto } from "./dto/login.dto.js";
import { CreateUsersDto } from "../users/dto/users.dto.js";
import { UsersService } from "../users/users.service.js";
import { JwtGaurd } from "./gaurd/jwt.gaurd.js";

@Controller("auth")
export class AuthController {
    constructor(private readonly authService: AuthService, private readonly userService: UsersService) {}

    @Post("login")
    async login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
        const { accessToken} = await this.authService.login(dto);
        response.cookie('accessToken', accessToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
        return {
            message: 'User logged in successfully',
            success: true
        };
    }

    @Post("register")
    async register(@Body() dto: CreateUsersDto, @Res({ passthrough: true }) response: Response) {
        const { accessToken } = await this.userService.create(dto);
        response.cookie('accessToken', accessToken, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
        return {
            message: 'User registered successfully',
            success: true
        };
    }

    @Post("logout")
    @HttpCode(HttpStatus.OK)
    @UseGuards(JwtGaurd)
    async logout(@Res({ passthrough: true }) response: Response, @Req() request: Request) {
        const token: unknown = request.cookies?.accessToken;
        if (typeof token !== 'string' || !token) {
            throw new UnauthorizedException("No token found");
        }
        const result = await this.authService.logout(token);
        response.clearCookie('accessToken', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
        return result;
    }

    @Post("check")
    @UseGuards(JwtGaurd)
    async check(@Req() request: Request) {
        
        return {
            message: 'User is authenticated',
            success: true
        };
    }
}