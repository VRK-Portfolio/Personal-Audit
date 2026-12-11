import { IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { OmitType, PartialType } from "@nestjs/mapped-types";

export class CreateUsersDto {

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    fullName!: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    email!: string;

    @IsOptional()
    @IsString()
    @MaxLength(10)
    @MinLength(10)
    phoneNumber?: string;

    @IsString()
    @IsNotEmpty()
    @MinLength(8, { message: "Password must be at least 8 characters long" })
    @MaxLength(16, { message: "Password must be at most 16 characters long" })
    password!: string;


    @IsString()
    @IsNotEmpty()
    @MinLength(8, { message: "Password must be at least 8 characters long" })
    @MaxLength(16, { message: "Password must be at most 16 characters long" })
    confirmPassword!: string;

}

export class UpdateUsersDto extends OmitType(PartialType(CreateUsersDto), ['password', 'confirmPassword', 'email', 'phoneNumber']) {
    
}