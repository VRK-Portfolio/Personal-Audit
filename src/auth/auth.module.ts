import { Module } from "@nestjs/common";
import { AuthService } from "./auth.service.js";
import { AuthController } from "./auth.controller.js";
import { UsersModule } from "../users/users.module.js";
import { UsersService } from "../users/users.service.js";
import { TokenRevocationModule } from "./revocation/token-revocation.module.js";

@Module({
    imports: [UsersModule, TokenRevocationModule],
    controllers: [AuthController],
    providers: [AuthService, UsersService],
    exports: [AuthService, UsersService]
})
export class AuthModule {}