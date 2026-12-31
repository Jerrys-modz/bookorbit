import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, lt, sql, type SQL } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AUDIO_FORMAT_LIST } from '@bookorbit/types';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { audiobookProgress, authors, bookAuthors, bookFiles, bookMetadata, books } from '../../db/schema';

type Db = NodePgDatabase<typeof schema>;

const AUDIO_FORMATS = [...AUDIO_FORMAT_LIST];

function hasAudioFile(): SQL {
  return sql`exists (select 1 from ${bookFiles} where ${bookFiles.bookId} = ${books.id} and lower(${bookFiles.format}) in ${AUDIO_FORMATS})`;
}

function authorNames(): SQL<string> {
  return sql<string>`coalesce((
    select string_agg(${authors.name}, ', ' order by ${bookAuthors.displayOrder}, ${bookAuthors.authorId})
    from ${bookAuthors}
    inner join ${authors} on ${authors.id} = ${bookAuthors.authorId}
    where ${bookAuthors.bookId} = ${books.id}
  ), '')`;
}

const LIST_COLUMNS = { id: books.id, title: bookMetadata.title, folderPath: books.folderPath, author: authorNames() };

@Injectable()
export class GarminRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Books with audio that `scope` admits, newest first. */
  findRecent(scope: SQL | undefined, limit: number, offset: number) {
    return this.db
      .select(LIST_COLUMNS)
      .from(books)
      .leftJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(and(scope, hasAudioFile()))
      .orderBy(desc(books.addedAt), desc(books.id))
      .limit(limit)
      .offset(offset);
  }

  /** The account's started, unfinished audiobooks, last played first. */
  findListening(userId: number, scope: SQL | undefined, limit: number, offset: number) {
    return this.db
      .select(LIST_COLUMNS)
      .from(audiobookProgress)
      .innerJoin(books, eq(books.id, audiobookProgress.bookId))
      .leftJoin(bookMetadata, eq(bookMetadata.bookId, books.id))
      .where(
        and(eq(audiobookProgress.userId, userId), gt(audiobookProgress.percentage, 0), lt(audiobookProgress.percentage, 100), scope, hasAudioFile()),
      )
      .orderBy(desc(audiobookProgress.capturedAt), desc(books.id))
      .limit(limit)
      .offset(offset);
  }
}
