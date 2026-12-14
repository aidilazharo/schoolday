import test from 'node:test';
import assert from 'node:assert/strict';
import {schoolActivities,availableSchoolActivities} from '../src/school-activities.mjs';
test('KPM catalog has all 199 activity labels and removes existing public choices',()=>{assert.equal(schoolActivities.length,199);assert.equal(new Set(schoolActivities.map(x=>x.name)).size,199);assert.equal(availableSchoolActivities([{name:'bola sepak',private:false}]).some(x=>x.name==='Bola Sepak'),false);assert.equal(availableSchoolActivities([{name:'Bola Sepak',private:true}]).some(x=>x.name==='Bola Sepak'),true)});
