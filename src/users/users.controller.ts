import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from "@nestjs/common";
import { SafeUser, UsersService } from "./users.service";
import { JwtAccessGuard } from "../auth/gaurd/jwt-access.gaurd";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import type { ApiResponse } from "../common/response/api-response";

@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) {}

    @Post()
    @UseGuards(JwtAccessGuard)
    async create(@Body() createUserDto: CreateUserDto): ApiResponse<SafeUser> {
        // Call the create method from the UsersService here
        return this.usersService.create(createUserDto);
    }
    
    @Get(':id')
    @UseGuards(JwtAccessGuard)
    async getUserById(@Param('id', ParseUUIDPipe) id: string): ApiResponse<SafeUser> {
        return this.usersService.getUserById(id);
    }

    @Patch(':id')
    @UseGuards(JwtAccessGuard)
    async update(@Body() updateUserDto: UpdateUserDto, @Param('id', ParseUUIDPipe) id: string): ApiResponse<SafeUser> {
        return this.usersService.update(updateUserDto, id);
    }

    @Delete(':id')
    @UseGuards(JwtAccessGuard)
    async delete(@Param('id', ParseUUIDPipe) id: string): ApiResponse<{ id: string }> {
        return this.usersService.delete(id);
    }
}