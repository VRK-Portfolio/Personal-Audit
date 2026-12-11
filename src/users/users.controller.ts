import { UsersService } from "./users.service.js";
import { UpdateUsersDto } from "./dto/users.dto.js";
import { Body, Controller, Patch, UseGuards, Req, Delete, Get } from "@nestjs/common";
import { JwtGaurd } from "../auth/gaurd/jwt.gaurd.js";
import type { AuthenticatedUser } from "../@types/authenticated-user.js";
@Controller("users")
export class UsersController {
    constructor(private readonly usersService: UsersService) {}


    @Patch("update")
    @UseGuards(JwtGaurd)
    async update(@Body() dto: UpdateUsersDto, @Req() req: AuthenticatedUser) {
        return await this.usersService.update(dto, req.userId);
    }

    @Delete("delete")
    @UseGuards(JwtGaurd)
    async delete(@Req() req: AuthenticatedUser) {
        return await this.usersService.delete(req.userId);
    }

    @Get("me")
    @UseGuards(JwtGaurd)
    async me(@Req() req: AuthenticatedUser) {
        return await this.usersService.getMe(req.userId);
    }
}