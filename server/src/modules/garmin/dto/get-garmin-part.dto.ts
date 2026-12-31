import { Matches } from 'class-validator';

export class GetGarminPartDto {
  @Matches(/^[0-9a-f]{16}$/)
  layout!: string;
}
