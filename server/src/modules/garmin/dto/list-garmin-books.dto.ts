import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const GARMIN_LISTS = ['up-next', 'listening', 'recent'] as const;
export type GarminList = (typeof GARMIN_LISTS)[number];

export class ListGarminBooksDto {
  @IsIn(GARMIN_LISTS)
  list!: GarminList;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10_000)
  page: number = 0;
}
