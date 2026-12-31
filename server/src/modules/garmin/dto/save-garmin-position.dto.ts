import { IsInt, Max, Min } from 'class-validator';

export class SaveGarminPositionDto {
  @IsInt()
  @Min(0)
  positionSeconds!: number;

  /** Unix seconds: Monkey C has no 64-bit JSON numbers it can build cheaply, and no ISO formatter. */
  @IsInt()
  @Min(0)
  @Max(4_294_967_295)
  capturedAt!: number;
}
