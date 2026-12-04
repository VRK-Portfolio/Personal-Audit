import { Injectable } from "@nestjs/common";
import { RegisterDto } from "./dto/register.dto";
import { SafeUser, UsersService,  } from "../users/users.service";
import { errorResponse, successResponse, type ApiResponse } from "../common/response/api-response";
import { LoginDto } from "./dto/login.dto";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";

@Injectable()
export class AuthService {
    constructor(
        private readonly userService: UsersService,
        private readonly jwtService: JwtService,
    ) {}

    private async buildAuthResponse(user: SafeUser): Promise<ApiResponse<SafeUser & { token: string }>> {
        const accessToken = await this.jwtService.signAsync({ sub: user.id, email: user.email });
        return successResponse({ ...user, token: accessToken }, 'Login Successful');
    }

    async register(dto: RegisterDto): ApiResponse<SafeUser & { token: string }> {
        const user = await this.userService.create(dto);
        if(user.success) {
            return this.buildAuthResponse(user.data);
        } else {
            return errorResponse('Registration Failed');
        }
    }

    async login(dto: LoginDto): ApiResponse<SafeUser & { token: string }> {

        try {
            const userWithHash = await this.userService.findByEmailWithPassword(dto.email);
            
            if (!userWithHash.success) {
                return errorResponse('Invalid login credentials');
            }

            const isPasswordValid = await bcrypt.compare(dto.password, userWithHash.data.passwordHash);

            if (!isPasswordValid) {
                return errorResponse('Invalid login credentials');
            }

            if (userWithHash.success) {
                return this.buildAuthResponse(userWithHash.data);
            } else {
                return errorResponse('Invalid login credentials');
            }
        } catch {
            return errorResponse('Invalid login credentials');
        }
    }
}