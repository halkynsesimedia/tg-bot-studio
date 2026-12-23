import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNumber,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  IsObject,
  IsISO8601,
  ArrayMinSize,
  ValidateNested,
} from 'class-validator';

/**
 * One A/B variant payload.
 */
export class BroadcastVariantDto {
  /** Variant label ("A", "B", ...). */
  @IsOptional()
  @IsString()
  @Length(1, 20)
  label?: string;

  /** Variant message text. */
  @IsString()
  @IsOptional()
  @MaxLength(4096)
  messageText?: string;

  @IsOptional() @IsObject() content?: Record<string, unknown>;

  /** Optional variant media. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  mediaUrl?: string;

  /** Optional variant buttons. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  buttons?: unknown[];
}

/**
 * Broadcast creation payload (single broadcast or up to 3 A/B variants).
 */
export class BroadcastAudienceDto {
  /** Audience selector. */
  @IsOptional()
  @IsIn(['all', 'language', 'recent'])
  targetType?: 'all' | 'language' | 'recent';

  /** Required when `targetType=language`. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;

  /** Required when `targetType=recent` (days). */
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(365)
  recentDays?: number;
}

export class CreateBroadcastDto extends BroadcastAudienceDto {
  @IsOptional() @IsString() @Length(36, 36) reviewId?: string;
  /** Message text (Telegram HTML allowed). */
  @IsString()
  @IsOptional()
  @MaxLength(4096)
  messageText?: string;

  @IsOptional() @IsObject() content?: Record<string, unknown>;

  /** Optional media URL. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  mediaUrl?: string;

  /** Optional inline buttons. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  buttons?: unknown[];

  /** A/B variants (2-3 entries switch the payload into experiment mode). */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => BroadcastVariantDto)
  variants?: BroadcastVariantDto[];

  @IsOptional() @IsISO8601() scheduledAt?: string;

  /** Deterministic test split size in percent. */
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(50)
  testSplitPercent?: number;
}
