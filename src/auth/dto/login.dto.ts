import { IsNotEmpty, IsString, MinLength, MaxLength } from "class-validator";

export class LoginDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    email: string;


    @IsString()
    @IsNotEmpty()
    @MinLength(8, { message: "Password must be at least 8 characters long" })
    @MaxLength(16, { message: "Password must be at most 16 characters long" })
    password: string;
}