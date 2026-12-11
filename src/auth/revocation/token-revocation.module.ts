import { Global, Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { RevokedToken } from "./revoked-token.entity";
import { TokenRevocationService } from "./token-revocation.service";

@Global()
@Module({
    imports: [TypeOrmModule.forFeature([RevokedToken])],
    providers: [TokenRevocationService],
    exports: [TokenRevocationService],
})
export class TokenRevocationModule {}
