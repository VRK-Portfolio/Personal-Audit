import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RevokedToken } from "./revoked-token.entity.js";
import { TokenRevocationService } from "./token-revocation.service.js";

@Global()
@Module({
    imports: [TypeOrmModule.forFeature([RevokedToken])],
    providers: [TokenRevocationService],
    exports: [TokenRevocationService],
})
export class TokenRevocationModule {}
