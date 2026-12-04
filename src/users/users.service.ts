import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { User } from "./entities/user.entity";
import { Repository } from "typeorm";
import { CreateUserDto } from "./dto/create-user.dto";
import * as bcrypt from 'bcrypt';
import { UpdateUserDto } from "./dto/update-user.dto";
import { ApiResponse, errorResponse, ErrorResponse, successResponse, SuccessResponse } from "../common/response/api-response";

export type SafeUser = Omit<User, 'passwordHash'>;
@Injectable()
export class UsersService {

    constructor(
        @InjectRepository(User)
        private readonly userRepository: Repository<User>
    ) {}

    /**
     * Normalizes an email by trimming whitespace and converting to lowercase.
     * @param {string} email The email to normalize
     * @returns {string} The normalized email
     */
    private normalizeEmail(email: string): string {
        return email.trim().toLowerCase();
    }

    /**
     * Converts a user entity to a safe user by omitting the password hash.
     * @param {User} user The user entity to convert to a safe user
     * @returns {SafeUser} The user without the password hash
     */
    private toSafeUser(user: User): SafeUser {
        // Destructure the password hash out of the user object and return the rest as a safe user
        const { passwordHash: _ignored, ...rest } = user;
        return rest;
    }

    /**
     * Creates a new user with the provided information. Throws a conflict exception if a user with the same email already exists.
     * @param {CreateUserDto} dto The data transfer object containing the new user's information
     * @returns {SafeUser} The newly created user without the password hash
     */

    async create(dto: CreateUserDto): ApiResponse<SafeUser> {
        // Normalize the email and check if a user with the same email already exists
        const email = this.normalizeEmail(dto.email);

        // Check if a user with the same email already exists
        const existing = await this.userRepository.findOne({ where: { email } });
        if (existing) {
            return errorResponse('User with this email already exists');
        }

        // Hash the password before saving the user
        const passwordHash = await bcrypt.hash(dto.password, 10);

        // Create a new user instance with the normalized email, hashed password, and trimmed full name
        const user = this.userRepository.create({
            email,
            passwordHash: passwordHash,
            fullName: dto.fullName.trim()
        });

        // Save the new user to the database and return the safe version
        const saved = await this.userRepository.save(user);
        return successResponse(this.toSafeUser(saved), 'User created successfully');
    }

    /**
     * Updates an existing user's information based on the provided data transfer object and user ID.
     * @param {UpdateUserDto} dto The data transfer object containing the updated user information
     * @param {string} id The ID of the user to update
     * @returns {SafeUser} The updated user without the password hash
     */
    async update(dto: UpdateUserDto, id: string): ApiResponse<SafeUser> {
        // Find the user by ID and throw if not found
        const user = await this.userRepository.findOne({ where: { id } });

        // Throw if user not found
        if(!user) {
            throw new NotFoundException('User not found');
        }
        // Check if email is being updated and if it conflicts with existing users
        if(dto.email !== undefined) {
            // Normalize the email and check for duplicates
            const normalizedEmail = this.normalizeEmail(dto.email);
            // If the normalized email is different from the current one, check for duplicates
            if (normalizedEmail != user.email) {
                const duplidate = await this.userRepository.findOne({
                    where: { email: normalizedEmail }
                })
                if (duplidate) {
                    return errorResponse('User with this email already exists');
                }
            }
        }
        // Update the user's full name if provided
        if(dto.fullName !== undefined) {
            user.fullName = dto.fullName.trim();
        }

        // Update the user's email if provided
        if(dto.email !== undefined) {
            user.email = this.normalizeEmail(dto.email);
        }
        // Save the updated user and return the safe version
        const updated = await this.userRepository.save(user);
        return successResponse(this.toSafeUser(updated), 'User updated successfully');
    }

    /**
     * Deletes a user by their ID. Throws a NotFoundException if the user does not exist.
     * @param {string} id The ID of the user to delete
     * @returns An object containing a success message and the ID of the deleted user
     */
    async delete(id: string): ApiResponse<{  id: string }> {
        // Find the user by ID and throw if not found
        const user = await this.userRepository.findOne({ where: { id } });
        // Throw if user not found
        if(!user) {
            return errorResponse('User not found');
        }
        // Remove the user from the database
        await this.userRepository.remove(user);
        return successResponse({ id }, 'User deleted successfully');
    }


    async getUserById(id: string): ApiResponse<SafeUser> {
        const user = await this.userRepository.findOne({ where: { id } });
        if(!user) {
            return errorResponse('User not found');
        }
        return successResponse(this.toSafeUser(user), 'User retrieved successfully');
    }

    async findByEmailWithPassword(email: string): ApiResponse<SafeUser & { passwordHash: string }> {
        const user =  await this.userRepository.createQueryBuilder('user')
            .addSelect('user.passwordHash')
            .where('user.email = :email', { email: this.normalizeEmail(email) })
            .getOne();

        if(!user) {
            return errorResponse('User not found');
        }

        return successResponse(user, 'User retrieved successfully');
    }
}