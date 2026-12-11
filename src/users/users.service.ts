import { UserEntity } from "./entity/users.entity.js";
import { InjectRepository } from "@nestjs/typeorm";
import { CreateUsersDto, UpdateUsersDto } from "./dto/users.dto.js";
import { FindOptionsWhere, Repository } from "typeorm";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { errorResponse } from "../common/response/api-response.js";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { AuthService } from "../auth/auth.service.js";

export class UsersService {


    constructor(
        @InjectRepository(UserEntity) private readonly userRepository: Repository<UserEntity>,
        private readonly jwtService: JwtService
    ) { }


    private safeUser(user: UserEntity) {
        const { password: _ignored, createdAt: _ignoredCreatedAt, updatedAt: _ignoredUpdatedAt, ...safeUser } = user;
        return { ...safeUser };
    }

    async create(dto: CreateUsersDto) {
        try {
            const normalizedEmail = dto.email.toLowerCase();
            const normalizedPhone = dto.phoneNumber?.trim();
            if(!normalizedEmail) {
                throw new ConflictException(errorResponse('Email is required'));
            }

            const existingUserByEmail = await this.userRepository.findOne({
                where: {
                    email: normalizedEmail
                }
            })
            if (existingUserByEmail) {
                throw new ConflictException(errorResponse('User with this email already exists'));
            }
            if(normalizedPhone) {
                const existingUserByPhone = await this.userRepository.findOne({
                    where: {
                        phoneNumber: normalizedPhone
                    }
                });
                if (existingUserByPhone) {
                    throw new ConflictException(errorResponse('User with this phone number already exists'));
                }
            }

            const user = this.userRepository.create({
                ...dto,
                email: normalizedEmail,
                phoneNumber: normalizedPhone
            });
            const savedUser = await this.userRepository.save(user);
            const payload = { sub: savedUser.id, email: savedUser.email, jti: randomUUID() };

            return { ...this.safeUser(savedUser), accessToken: await this.jwtService.signAsync(payload)};
        } catch (error) {
            throw error;
        }
    }


    async update(dto: UpdateUsersDto, userId: string) {
        try {

            const where: FindOptionsWhere<UserEntity> = { id: userId };
            const user = await this.userRepository.findOne({
                where: where
            });
            if (!user) {
                throw new ConflictException(errorResponse('User not found'));
            }

            const updatePayload: Partial<UserEntity> = dto;
            if (Object.keys(updatePayload).length > 0) {
                await this.userRepository.update(user.id, updatePayload);
            }
            const savedUser = await this.userRepository.findOne({
                where: { id: user.id },
            });
            if (!savedUser) {
                throw new NotFoundException(errorResponse('User not found after update'));
            }
            return this.safeUser(savedUser);
        } catch (error) {
            throw error;
        }
    }

    async delete(userId: string) {
        try {
            const where: FindOptionsWhere<UserEntity> = { id: userId };
            const user = await this.userRepository.findOne({
                where: where
            });
            if (!user) {
                throw new NotFoundException(errorResponse('User not found'));
            }
            await this.userRepository.delete(user.id);
            return { message: 'User deleted successfully' };
        } catch (error) {
            throw error;
        }
    }

    async getMe(userId: string) {
        try {
            const user = await this.userRepository.findOne({
                where: { id: userId }
            });
            if (!user) {
                throw new NotFoundException(errorResponse('User not found'));
            }
            return this.safeUser(user);
        } catch (error) {
            throw error;
        }
    }
}