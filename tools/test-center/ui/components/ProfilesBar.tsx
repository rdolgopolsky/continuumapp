import { useState } from 'react';
import { BookmarkPlus, Play, Trash2 } from 'lucide-react';
import type { ProfileDefinition } from '../../shared/types';

interface ProfilesBarProps {
  profiles: ProfileDefinition[];
  activeProfileId: string;
  selectedCount: number;
  busy: boolean;
  onSelectProfile: (profile: ProfileDefinition) => void;
  onRunRecommended: (profile: ProfileDefinition) => void;
  onSaveProfile: (name: string, description: string) => Promise<void>;
  onDeleteProfile: (id: string) => Promise<void>;
}

export function ProfilesBar(props: ProfilesBarProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const handleSave = async () => {
    if (!name.trim()) return;
    await props.onSaveProfile(name.trim(), description.trim());
    setName('');
    setDescription('');
    setCreating(false);
  };

  return (
    <div className="tc-card">
      <div className="tc-card__head">
        <h2 className="tc-card__title">Профілі тестування</h2>
        <button
          type="button"
          className="tc-btn tc-btn--sm"
          onClick={() => setCreating((prev) => !prev)}
          disabled={props.selectedCount === 0}
        >
          <BookmarkPlus size={14} />
          <span>Зберегти власний набір ({props.selectedCount})</span>
        </button>
      </div>

      <div className="tc-profiles">
        {props.profiles.map((profile) => {
          const active = profile.id === props.activeProfileId;
          return (
            <div key={profile.id} className="tc-tags">
              <button
                type="button"
                className={active ? 'tc-profile-pill tc-profile-pill--active' : 'tc-profile-pill'}
                onClick={() => props.onSelectProfile(profile)}
                title={profile.description}
              >
                <span>{profile.name}</span>
                <span className="tc-tag">{profile.id === 'custom-selection' ? props.selectedCount : profile.itemIds.length}</span>
              </button>
              {profile.recommended && (
                <button type="button" className="tc-btn tc-btn--sm" disabled={props.busy || !profile.itemIds.length}
                  onClick={() => props.onRunRecommended(profile)}>
                  <Play size={12} />
                  <span>Запустити рекомендоване</span>
                </button>
              )}
              {!profile.builtIn && (
                <button
                  type="button"
                  className="tc-btn tc-btn--sm"
                  onClick={() => void props.onDeleteProfile(profile.id)}
                  title="Видалити збережений набір"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {creating && (
        <div className="tc-toolbar">
          <input
            type="text"
            className="tc-toolbar__grow"
            placeholder="Назва набору тестів"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <input
            type="text"
            className="tc-toolbar__grow"
            placeholder="Короткий опис (необов’язково)"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <button
            type="button"
            className="tc-btn tc-btn--primary tc-btn--sm"
            onClick={() => void handleSave()}
          >
            Зберегти
          </button>
        </div>
      )}
    </div>
  );
}
