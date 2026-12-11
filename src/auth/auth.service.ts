import { JwtService } from "@nestjs/jwt";
import { Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { LoginDto } from "./dto/login.dto.js";
import { Repository } from "typeorm";
import { InjectRepository } from "@nestjs/typeorm";
import { UserEntity } from "../users/entity/users.entity.js";
import { TokenRevocationService } from "./revocation/token-revocation.service.js";

@Injectable()
export class AuthService {
    constructor(
        @InjectRepository(UserEntity)
        private readonly userRepository: Repository<UserEntity>,
        private readonly jwtService: JwtService,
        private readonly tokenRevocationService: TokenRevocationService,
    ) {}

    async login(dto: LoginDto) {
        const normalizedEmail = dto.email.toLowerCase();

        const user = await this.userRepository.findOne({ where: {
            email: normalizedEmail,
            password: dto.password
        }});
        if (!user) {
            throw new NotFoundException("Invalid email or password");
        }

        const payload = { sub: user.id, email: user.email, jti: randomUUID() };
        return {
            ...user,
            accessToken: this.jwtService.sign(payload),
        };
    }


    async logout(token: string) {
        await this.tokenRevocationService.revoke(token);
        return { message: "User logged out successfully", success: true };
    }

}