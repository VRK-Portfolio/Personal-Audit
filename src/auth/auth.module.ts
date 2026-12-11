import { Module } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { AuthController } from "./auth.controller";
import { UsersModule } from "../users/users.module";
import { UsersService } from "../users/users.service";
import { TokenRevocationModule } from "./revocation/token-revocation.module";

@Module({
    imports: [UsersModule, TokenRevocationModule],
    controllers: [AuthController],
    providers: [AuthService, UsersService],
    exports: [AuthService, UsersService]
})
export class AuthModule {}