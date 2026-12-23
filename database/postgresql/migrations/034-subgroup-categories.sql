-- Retain all legacy kinds. Additional categories are limited to subgroup rooms.
ALTER TABLE institution_rooms DROP CONSTRAINT institution_rooms_kind_check,
 ADD CONSTRAINT institution_rooms_kind_check CHECK (
   kind IN ('wall','class','course','club','research','staff','support','administration')
   OR (NOT community_group AND id LIKE 'subgroup-%' AND kind IN ('standard','form','subject','faculty','department','programme','teacher','parent','alumni'))
 );
